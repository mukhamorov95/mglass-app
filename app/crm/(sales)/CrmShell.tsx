'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { SEARCH_OPEN_EVENT } from '@/lib/search'
import { SOFT_LIMIT_MIN, workMinutesBetween } from '@/lib/crm/responseTimer'

type Waiting = { state: string; waiting_since: string | null }

const VIEWS = [
  { href: '/crm/pipeline', label: 'Воронка', icon: BoardIcon },
  { href: '/crm/today', label: 'Сегодня', icon: SunIcon },
  { href: '/crm/inbox', label: 'Входящие', icon: InboxIcon },
] as const

// Красный счётчик у «Входящих» — срочные: пропущенные звонки и те, кто ждёт
// первого ответа дольше норматива (15 рабочих минут), как на макете.
function urgentCount(w: Waiting[], now: Date): number {
  return w.filter(x => x.state === 'missed'
    || (x.waiting_since && workMinutesBetween(new Date(x.waiting_since), now) >= SOFT_LIMIT_MIN)).length
}

export default function CrmShell({ userName, children }: { userName: string; children: React.ReactNode }) {
  const path = usePathname()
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

  const active = VIEWS.find(v => path === v.href || path.startsWith(v.href + '/'))?.href
  const when = now.toLocaleString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' })
  const initial = (userName[0] ?? '·').toUpperCase()
  const cnt = urgent ? <span className="min-w-[18px] rounded-full bg-[#fdecea] px-[5px] text-center text-[11px] font-medium tabular-nums text-[#b42318]">{urgent}</span> : null

  return (
    <div ref={rootRef} className="fixed inset-0 z-[60] flex flex-col bg-[#f5f5f3] text-[13px] leading-[1.45] text-[#111110] [&_button:not(:disabled)]:cursor-pointer [&_:is(a,button,summary,[role=button]):focus-visible]:outline-2 [&_:is(a,button,summary,[role=button]):focus-visible]:outline-offset-1 [&_:is(a,button,summary,[role=button]):focus-visible]:outline-[#111110]">
      <header className="flex h-12 flex-none items-center gap-4 border-b border-[#e4e4e0] bg-white px-3.5 md:px-4">
        <div className="flex items-center gap-2 whitespace-nowrap font-semibold">
          <Link href="/" title="Вернуться в приложение" className="-ml-1 grid h-7 w-6 place-items-center rounded-md text-[#9a9a95] hover:bg-[#f5f5f3] hover:text-[#111110]">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M10 3L5 8l5 5" /></svg>
          </Link>
          CRM <small className="hidden text-[13px] font-normal text-[#9a9a95] sm:inline">Продажи · розница</small>
        </div>
        <nav className="hidden gap-0.5 md:flex">
          {VIEWS.map(v => (
            <Link key={v.href} href={v.href}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 ${active === v.href ? 'bg-[#efefec] font-semibold text-[#111110]' : 'text-[#5f5f5a] hover:bg-[#f5f5f3]'}`}>
              {v.label}{v.href === '/crm/inbox' && cnt}
            </Link>
          ))}
        </nav>
        <button onClick={() => window.dispatchEvent(new Event(SEARCH_OPEN_EVENT))}
          className={`ml-auto hidden h-[30px] w-[260px] items-center gap-2 rounded-md border border-[#e4e4e0] bg-[#fafaf8] px-2.5 text-[#9a9a95] lg:flex ${active === '/crm/pipeline' ? 'invisible' : ''}`}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="7" cy="7" r="5" /><path d="M11 11l3.5 3.5" /></svg>
          Имя, телефон, № заказа
          <kbd className="ml-auto rounded border border-b-2 border-[#e4e4e0] bg-white px-[5px] py-0.5 font-sans text-[11px] leading-none text-[#5f5f5a]">⌘K</kbd>
        </button>
        <div className="ml-auto flex items-center gap-2 whitespace-nowrap text-[#5f5f5a] lg:ml-0">
          <span className="hidden first-letter:uppercase md:inline">{when}</span>
          <span className="grid h-6 w-6 flex-none place-items-center rounded-full bg-[#e7e5de] text-[11px] font-semibold text-[#4a4a46]">{initial}</span>
          <span className="hidden md:inline">{userName}</span>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-auto">{children}</main>

      <nav className="grid flex-none grid-cols-3 border-t border-[#e4e4e0] bg-white pb-[max(18px,env(safe-area-inset-bottom))] pt-1.5 md:hidden">
        {VIEWS.map(v => {
          const Icon = v.icon
          return (
            <Link key={v.href} href={v.href}
              className={`relative flex flex-col items-center gap-0.5 text-[11px] ${active === v.href ? 'font-semibold text-[#111110]' : 'text-[#9a9a95]'}`}>
              <Icon />{v.label}
              {v.href === '/crm/inbox' && cnt && <span className="absolute -top-1 left-[calc(50%+6px)]">{cnt}</span>}
            </Link>
          )
        })}
      </nav>
    </div>
  )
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
