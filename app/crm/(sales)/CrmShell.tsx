'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { SEARCH_OPEN_EVENT } from '@/lib/search'
import { SOFT_LIMIT_MIN, workMinutesBetween } from '@/lib/crm/responseTimer'
import { themeVars, type Theme } from '@/lib/design/tokens'
import { Spark, IconMoon, IconSun, IconCheck, IconUser, IconHome, IconClock, IconHash } from '@/components/mg/icons'

// Тема CRM (дизайн B+C): светлая по умолчанию, выбор человека — в браузере.
const THEME_KEY = 'mg-crm-theme'

type Waiting = { state: string; waiting_since: string | null }

const VIEWS = [
  { href: '/crm/pipeline', label: 'Воронка', icon: BoardIcon },
  { href: '/crm/today', label: 'Сегодня', icon: SunIcon },
  { href: '/crm/inbox', label: 'Входящие', icon: InboxIcon },
] as const

// Списки рядом с воронкой (на телефоне — только три главных раздела внизу).
// «Объекты» — только тем, кому они положены (canObjects); «Документы» — всем в CRM:
// менеджер видит свои, владелец — все и может переключиться на свои.
const LISTS = [
  { href: '/crm/tasks', label: 'Задачи', icon: IconCheck },
  { href: '/crm/clients', label: 'Клиенты', icon: IconUser },
  { href: '/crm/objects', label: 'Объекты', icon: IconHome, objects: true },
  { href: '/crm/documents', label: 'Документы', icon: IconDoc },
  { href: '/crm/me', label: 'Мои цифры', icon: IconHash },
] as const

// Красный счётчик у «Входящих» — срочные: пропущенные звонки и те, кто ждёт
// первого ответа дольше норматива (15 рабочих минут), как на макете.
function urgentCount(w: Waiting[], now: Date): number {
  return w.filter(x => x.state === 'missed'
    || (x.waiting_since && workMinutesBetween(new Date(x.waiting_since), now) >= SOFT_LIMIT_MIN)).length
}

export default function CrmShell({ userName, isOwner = false, canObjects = false, canTeam = false, children }: { userName: string; isOwner?: boolean; canObjects?: boolean; canTeam?: boolean; children: React.ReactNode }) {
  const path = usePathname()
  const [theme, setTheme] = useState<Theme>('light')
  useEffect(() => {
    let t: string | null = null
    try { t = localStorage.getItem(THEME_KEY) } catch {}
    if (t === 'dark') Promise.resolve().then(() => setTheme('dark'))
  }, [])
  const [urgent, setUrgent] = useState<number | null>(null)
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    let alive = true
    const load = () => fetch('/api/crm/today', { cache: 'no-store' })
      .then(r => r.ok ? r.json() : null)
      .then(j => { if (!alive || !j) return; const d = new Date(); setNow(d); setUrgent(Array.isArray(j.waiting) ? urgentCount(j.waiting, d) : null) })
      .catch(() => {})
    load()
    const t = setInterval(load, 60_000)
    return () => { alive = false; clearInterval(t) }
  }, [])

  // Меню приложения лежит под слоем CRM и не видно, но ловило Tab и скринридер (34 пункта до вкладок CRM).
  // Закрываем его, пока открыт /crm/*; при уходе со страницы атрибут снимается. Палитра ⌘K — после <main>, не трогается.
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const main = rootRef.current?.closest('main')
    const hidden: Element[] = []
    for (let el = main?.previousElementSibling; el; el = el.previousElementSibling) {
      if (!el.hasAttribute('inert')) { el.setAttribute('inert', ''); hidden.push(el) }
    }
    return () => hidden.forEach(el => el.removeAttribute('inert'))
  }, [])

  // Карточка сделки — часть воронки: пункт «Воронка» остаётся подсвеченным.
  const inDeal = /^\/crm\/(deal|lead)\//.test(path)
  const navPath = inDeal ? '/crm/pipeline' : path
  // В карточке сделки меню сворачивается в узкую полосу иконок (как в amo) — место под три колонки.
  const rail = inDeal
  const hide = rail ? 'sr-only' : ''
  const lists = LISTS.filter(v => !('objects' in v) || canObjects)
  const active = [...VIEWS, ...lists].find(v => navPath === v.href || navPath.startsWith(v.href + '/'))?.href
  const when = now.toLocaleString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' })
  const initial = (userName[0] ?? '·').toUpperCase()
  const cnt = urgent ? <span className="min-w-[18px] rounded-full bg-[var(--mg-redBg)] px-[5px] text-center text-[11px] font-medium tabular-nums text-[var(--mg-red)]">{urgent}</span> : null

  const toggleTheme = () => { const t = theme === 'light' ? 'dark' : 'light'; setTheme(t); try { localStorage.setItem(THEME_KEY, t) } catch {} }

  return (
    <div ref={rootRef} style={themeVars(theme)} data-mg-theme={theme}
      className="fixed inset-0 z-[60] flex bg-[var(--mg-bg)] text-[13px] leading-[1.45] text-[var(--mg-label)] antialiased [&_button:not(:disabled)]:cursor-pointer [&_:is(a,button,summary,[role=button]):focus-visible]:outline-2 [&_:is(a,button,summary,[role=button]):focus-visible]:outline-offset-1 [&_:is(a,button,summary,[role=button]):focus-visible]:outline-[var(--mg-label)]">
      {/* Боковое меню (B+C): стекло, разделы, ИИ, тема. На телефоне — шапка сверху и панель снизу. */}
      <aside className={`hidden ${rail ? 'w-[60px] items-center px-1.5' : 'w-[232px] px-2.5'} flex-none flex-col border-r border-[var(--mg-separator)] pb-3 pt-3 backdrop-blur-2xl backdrop-saturate-150 [background:var(--mg-glass)] md:flex`}>
        <div className="flex items-center gap-2 px-1.5 py-1">
          <Link href="/" title="Вернуться в приложение" className="grid h-7 w-7 place-items-center rounded-[8px] bg-[var(--mg-tint)] text-[11px] font-bold text-[var(--mg-onTint)]">M</Link>
          <div className={`min-w-0 leading-tight ${hide}`}><div className="text-[14px] font-semibold">CRM</div><div className="text-[11px] text-[var(--mg-label3)]">Продажи · розница</div></div>
        </div>
        <button onClick={() => window.dispatchEvent(new Event(SEARCH_OPEN_EVENT))}
          title="Поиск ⌘K" className={`mt-3 flex h-8 items-center gap-1.5 rounded-[9px] bg-[var(--mg-fill2)] px-2 text-[13px] text-[var(--mg-label3)] hover:bg-[var(--mg-fill)] ${rail ? 'w-9 justify-center' : ''}`}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="7" cy="7" r="5" /><path d="M11 11l3.5 3.5" /></svg>
          <span className={`flex-1 text-left ${hide}`}>Поиск</span>
          <kbd className={`rounded-[4px] bg-[var(--mg-surface)] px-1 font-sans text-[10px] ${hide}`}>⌘K</kbd>
        </button>
        <div className={`mb-0.5 mt-4 px-2 text-[11px] font-medium text-[var(--mg-label3)] ${rail ? 'sr-only' : ''}`}>Продажи</div>
        {VIEWS.map(v => {
          const Icon = v.icon
          const on = active === v.href
          return (
            <Link key={v.href} href={v.href} aria-current={on ? 'page' : undefined} title={rail ? v.label : undefined}
              className={`relative mt-0.5 flex h-8 items-center gap-2 rounded-[8px] px-2 ${rail ? 'mt-1.5 w-9 justify-center' : ''} ${on ? 'bg-[var(--mg-fill)] font-medium' : 'text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)]'}`}>
              <span className="grid w-4 place-items-center [&_svg]:h-4 [&_svg]:w-4"><Icon /></span>
              <span className={`flex-1 ${hide}`}>{v.label}</span>
              {v.href === '/crm/inbox' && cnt && (rail ? <span className="absolute -right-2 -top-1.5">{cnt}</span> : cnt)}
            </Link>
          )
        })}
        <div className={`mb-0.5 mt-4 px-2 text-[11px] font-medium text-[var(--mg-label3)] ${rail ? 'sr-only' : ''}`}>Клиенты</div>
        {lists.map(v => {
          const Icon = v.icon
          const on = active === v.href
          return (
            <Link key={v.href} href={v.href} aria-current={on ? 'page' : undefined} title={rail ? v.label : undefined}
              className={`mt-0.5 flex h-8 items-center gap-2 rounded-[8px] px-2 ${rail ? 'mt-1.5 w-9 justify-center' : ''} ${on ? 'bg-[var(--mg-fill)] font-medium' : 'text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)]'}`}>
              <span className="grid w-4 place-items-center"><Icon s={15} /></span><span className={hide}>{v.label}</span>
            </Link>
          )
        })}
        {canTeam && (
          <>
            <div className={`mb-0.5 mt-4 px-2 text-[11px] font-medium text-[var(--mg-label3)] ${rail ? 'sr-only' : ''}`}>Команда</div>
            <Link href="/crm/team" aria-current={path.startsWith('/crm/team') ? 'page' : undefined} title={rail ? 'Кто и с чего работает' : undefined}
              className={`mt-0.5 flex h-8 items-center gap-2 rounded-[8px] px-2 ${rail ? 'mt-1.5 w-9 justify-center' : ''} ${path.startsWith('/crm/team') ? 'bg-[var(--mg-fill)] font-medium' : 'text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)]'}`}>
              <span className="grid w-4 place-items-center"><IconClock s={15} /></span><span className={hide}>Кто и с чего работает</span>
            </Link>
          </>
        )}
        {isOwner && (
          <>
            <div className={`mb-0.5 mt-4 px-2 text-[11px] font-medium text-[var(--mg-label3)] ${rail ? 'sr-only' : ''}`}>ИИ</div>
            <Link href="/admin/agents" title={rail ? 'Командный центр' : undefined} className={`mt-0.5 flex h-8 items-center gap-2 rounded-[8px] px-2 text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)] ${rail ? 'mt-1.5 w-9 justify-center' : ''}`}><span className="grid w-4 place-items-center"><Spark s={15} /></span><span className={hide}>Командный центр</span></Link>
          </>
        )}
        <div className="flex-1" />
        <Link href="/" title={rail ? 'В приложение' : undefined} className={`mb-2 flex h-8 items-center gap-2 rounded-[8px] border border-[var(--mg-separator)] px-2 font-medium text-[var(--mg-label)] hover:bg-[var(--mg-fill2)] ${rail ? 'w-9 justify-center px-0' : ''}`}>
          <span className="grid w-4 place-items-center text-[15px] leading-none">←</span><span className={hide}>В приложение</span>
        </Link>
        {!rail && <div className="px-2 pb-2 text-[11px] text-[var(--mg-label3)] first-letter:uppercase">{when}</div>}
        <div className={`flex items-center gap-2 rounded-[10px] px-2 py-1.5 ${rail ? 'flex-col px-0' : ''}`}>
          <span title={userName} className="grid h-6 w-6 flex-none place-items-center rounded-full bg-[var(--mg-fill)] text-[11px] font-semibold text-[var(--mg-label2)]">{initial}</span>
          <span className={`min-w-0 flex-1 truncate ${hide}`}>{userName}</span>
          <button onClick={toggleTheme} aria-label={theme === 'light' ? 'Тёмная тема' : 'Светлая тема'} title={theme === 'light' ? 'Тёмная тема' : 'Светлая тема'}
            className="grid h-7 w-7 place-items-center rounded-[8px] text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)]">{theme === 'light' ? <IconMoon s={15} /> : <IconSun s={15} />}</button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 flex-none items-center gap-3 border-b border-[var(--mg-separator)] px-3.5 backdrop-blur-2xl [background:var(--mg-glass)] md:hidden">
          <Link href="/" title="Вернуться в приложение" className="-ml-1 grid h-7 w-6 place-items-center rounded-[8px] text-[var(--mg-label3)]">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M10 3L5 8l5 5" /></svg>
          </Link>
          <span className="font-semibold">CRM</span>
          <div className="flex-1" />
          <button onClick={toggleTheme} aria-label={theme === 'light' ? 'Тёмная тема' : 'Светлая тема'} className="grid h-7 w-7 place-items-center rounded-[8px] text-[var(--mg-label2)]">{theme === 'light' ? <IconMoon s={15} /> : <IconSun s={15} />}</button>
          <span className="grid h-6 w-6 flex-none place-items-center rounded-full bg-[var(--mg-fill)] text-[11px] font-semibold text-[var(--mg-label2)]">{initial}</span>
        </header>

        <main className="min-h-0 flex-1 overflow-auto">{children}</main>

        <nav aria-label="Основная навигация CRM" className="grid flex-none grid-cols-3 border-t border-[var(--mg-separator)] pb-[max(18px,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-2xl [background:var(--mg-glass)] md:hidden">
          {VIEWS.map(v => {
            const Icon = v.icon
            return (
              <Link key={v.href} href={v.href} aria-current={active === v.href ? 'page' : undefined}
                className={`relative flex min-h-11 flex-col justify-center items-center gap-0.5 text-[11px] ${active === v.href ? 'font-semibold text-[var(--mg-label)]' : 'text-[var(--mg-label3)]'}`}>
                <Icon />{v.label}
                {v.href === '/crm/inbox' && cnt && <span className="absolute -top-1 left-[calc(50%+6px)]">{cnt}</span>}
              </Link>
            )
          })}
        </nav>
      </div>
    </div>
  )
}

function IconDoc({ s = 15 }: { s?: number }) {
  return <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h6" /></svg>
}

function SunIcon() {
  return <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="8" cy="8" r="3" /><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6L13 13M3 13l1.4-1.4M11.6 4.4L13 3" /></svg>
}
function InboxIcon() {
  return <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"><path d="M2 9l2-6h8l2 6v4H2z" /><path d="M2 9h3.5l1 1.5h3l1-1.5H14" /></svg>
}
function BoardIcon() {
  return <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="1.5" y="2.5" width="3.5" height="11" rx="1" /><rect x="6.25" y="2.5" width="3.5" height="7" rx="1" /><rect x="11" y="2.5" width="3.5" height="9" rx="1" /></svg>
}
