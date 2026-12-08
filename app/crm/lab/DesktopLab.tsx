'use client'

import { useEffect, useMemo, useState } from 'react'
import type { BoardColumn } from '@/lib/crm/pipelineBoard'
import type { FeedEntry } from '@/lib/crm/dealFeed'
import { isStuck } from '@/lib/crm/stuckDeals'
import { loadJson } from '@/lib/toast'
import AgentsLab from './AgentsLab'
import { EASE, themeVars, type Theme } from '@/lib/design/tokens'
import { type Card, ZONES, rub, fmtDue, nextAction, daysSince, TONE, rank, Avatar, IconBoard, IconList, IconSearch, IconSun, IconInbox, IconAlert, IconCal, IconFlag, IconPause, IconPhone, IconOpen, IconX, Spark, I, type IP } from './kit'

// Версия для компьютера (08.12, референсы Attio): доска с карточками-строками, таблица, полная карточка
// сделки — «Главное», лента, «Детали». Только чтение: лента — GET ленты сделки приложения; у сделок
// amo лента живёт в amo, так и написано. Пункты меню, которых нет в прототипе, не открываются.

type Variant = 'calm' | 'glass' | 'ai'
type Quick = 'all' | 'late' | 'today' | 'none' | 'stuck'
type Board = { columns: BoardColumn[] }

const ZONE_DOT: Record<string, string> = { 1: 'var(--mg-blue)', 2: '#8e6cf0', 3: 'var(--mg-green)', null: 'var(--mg-label3)' }
const QUICK: { id: Quick; label: string; icon: React.ReactNode; tone: string }[] = [
  { id: 'late', label: 'Просрочено', icon: <IconAlert />, tone: 'var(--mg-red)' },
  { id: 'today', label: 'Сегодня', icon: <IconCal />, tone: 'var(--mg-blue)' },
  { id: 'none', label: 'Без шага', icon: <IconFlag />, tone: 'var(--mg-orange)' },
  { id: 'stuck', label: 'Без движения 14+', icon: <IconPause />, tone: 'var(--mg-label2)' },
]

export default function DesktopLab({ variant, theme, board, err, now }: { variant: Variant; theme: Theme; board: Board | null; err: string | null; now: number }) {
  const ai = variant === 'ai'
  const calm = variant === 'calm'
  const [view, setView] = useState<'board' | 'table'>('board')
  const [page, setPage] = useState<'deals' | 'agents'>('deals')
  const [zone, setZone] = useState<0 | 1 | 2 | 3 | -1>(0)
  const [quick, setQuick] = useState<Quick>('all')
  const [resp, setResp] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Card | null>(null)
  const [aiOpen, setAiOpen] = useState(false)

  const cols = useMemo(() => (board?.columns ?? []).filter(c => c.kind === 'open'), [board])
  const all: Card[] = useMemo(() => cols.flatMap(c => c.cards.map(card => ({ ...card, stageName: c.name, zone: c.zone, closed: false }))), [cols])
  const people = useMemo(() => [...new Set(all.map(c => c.responsible ?? '—'))].sort(), [all])
  const inZone = (z: number | null) => zone === 0 || (zone === -1 ? z == null : z === zone)
  const match = (c: Card, k: Quick) => k === 'all' ? true : k === 'stuck' ? isStuck(c.updatedAt, now) : k === 'none' ? c.taskState === 'none' : c.taskState === k
  const base = all.filter(c => inZone(c.zone) && (!resp || (c.responsible ?? '—') === resp)
    && (!q.trim() || [c.name, c.contact, c.orderNo, ...c.phones].some(s => s?.toLowerCase().includes(q.trim().toLowerCase()))))
  const shown = base.filter(c => match(c, quick))
  const count = (k: Quick) => base.filter(c => match(c, k)).length

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(null); setAiOpen(false) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const cardCls = calm ? 'rounded-[10px] border border-[var(--mg-separator)] bg-[var(--mg-surface)]' : 'rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)]'

  return (
    <div style={themeVars(theme)} className="absolute inset-0 flex bg-[var(--mg-bg)] text-[13px] text-[var(--mg-label)] antialiased [&_button]:cursor-pointer">
      <style>{`.mg-scroll{scrollbar-width:thin}@keyframes mgSlide{from{transform:translateX(40px);opacity:0}to{transform:none;opacity:1}}@keyframes mgFade{from{opacity:0}to{opacity:1}}`}</style>

      {/* Боковое меню */}
      <aside className={`flex w-[232px] shrink-0 flex-col border-r border-[var(--mg-separator)] px-2.5 pb-3 pt-3 ${calm ? 'bg-[var(--mg-bg)]' : 'backdrop-blur-xl [background:var(--mg-glass)]'}`}>
        <div className="flex items-center gap-2 px-2 py-1.5">
          <span className="grid h-6 w-6 place-items-center rounded-[7px] bg-[var(--mg-tint)] text-[11px] font-bold text-[var(--mg-onTint)]">M</span>
          <span className="text-[14px] font-semibold">M-Glass</span>
        </div>
        <label className="mt-2 flex h-8 items-center gap-1.5 rounded-[8px] bg-[var(--mg-fill2)] px-2 text-[var(--mg-label3)]">
          <IconSearch s={14} />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Поиск" className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--mg-label)] outline-none placeholder:text-[var(--mg-label3)]" />
          <kbd className="rounded-[4px] bg-[var(--mg-surface)] px-1 text-[10px] text-[var(--mg-label3)]">⌘K</kbd>
        </label>
        <Nav icon={<IconInbox s={15} />} label="Входящие" />
        <Nav icon={<IconSun s={15} />} label="Сегодня" />
        <Nav icon={<IconCal s={15} />} label="Задачи" />
        <Sect>Записи</Sect>
        <Nav icon={<IconBoard s={15} />} label="Сделки" active={page === 'deals'} count={all.length} onClick={() => setPage('deals')} />
        <Nav icon={<IconUser s={15} />} label="Клиенты" />
        <Nav icon={<IconHome s={15} />} label="Объекты" />
        <Sect>ИИ</Sect>
        <Nav icon={<Spark s={15} />} label="Командный центр" active={page === 'agents'} onClick={() => setPage('agents')} />
        <Sect>Виды</Sect>
        <Nav dot="var(--mg-label2)" label="Все открытые" active={quick === 'all' && !resp} onClick={() => { setPage('deals'); setQuick('all'); setResp(null) }} />
        {QUICK.map(x => <Nav key={x.id} dot={x.tone} label={x.label} count={count(x.id)} active={quick === x.id} onClick={() => { setPage('deals'); setQuick(quick === x.id ? 'all' : x.id) }} />)}
        <div className="flex-1" />
        {ai && (
          <button onClick={() => setAiOpen(true)} className="flex h-9 items-center gap-2 rounded-[10px] p-px" style={{ background: 'linear-gradient(90deg,var(--mg-ai1),var(--mg-ai2),var(--mg-ai3),var(--mg-ai4))' }}>
            <span className="flex h-full w-full items-center gap-2 rounded-[9px] bg-[var(--mg-surface)] px-2.5 text-[13px] font-medium"><Spark s={14} /> Спросить ИИ <span className="ml-auto text-[10px] text-[var(--mg-label3)]">прототип</span></span>
          </button>
        )}
      </aside>

      {/* Основная область */}
      {page === 'agents' && <main className="relative flex min-w-0 flex-1 flex-col"><AgentsLab calm={calm} now={now} /></main>}
      <main className={`flex min-w-0 flex-1 flex-col ${page === 'agents' ? 'hidden' : ''}`}>
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-[var(--mg-separator)] px-4">
          <span className="text-[13px] text-[var(--mg-label2)]">Сделки</span>
          <span className="text-[var(--mg-label3)]">/</span>
          <span className="text-[13px] font-semibold">Воронка «Продажи»</span>
          <span className="ml-1 rounded-[5px] bg-[var(--mg-fill2)] px-1.5 py-px text-[11px] tabular-nums text-[var(--mg-label2)]">{shown.length}</span>
          <div className="flex-1" />
          <span className="inline-flex rounded-[8px] bg-[var(--mg-fill2)] p-[2px]">
            {([['board', <IconBoard key="b" s={14} />, 'Доска'], ['table', <IconList key="t" s={14} />, 'Таблица']] as const).map(([k, icon, l]) => (
              <button key={k} onClick={() => setView(k)} className={`flex h-6 items-center gap-1 rounded-[6px] px-2 text-[12px] ${view === k ? 'bg-[var(--mg-surface)] font-medium shadow-[0_1px_3px_rgba(0,0,0,.12)]' : 'text-[var(--mg-label2)]'}`}>{icon}{l}</button>
            ))}
          </span>
        </header>

        {/* Фильтры одной строкой */}
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[var(--mg-separator)] px-4 py-2">
          {ZONES.map(z => (
            <button key={z.id} onClick={() => setZone(z.id)} className={`h-7 rounded-[7px] px-2.5 text-[12px] ${zone === z.id ? 'bg-[var(--mg-tint)] font-medium text-[var(--mg-onTint)]' : 'text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)]'}`}>{z.label}</button>
          ))}
          <span className="mx-1 h-4 w-px bg-[var(--mg-separator)]" />
          {QUICK.map(x => (
            <button key={x.id} onClick={() => setQuick(quick === x.id ? 'all' : x.id)}
              className={`flex h-7 items-center gap-1.5 rounded-[7px] border px-2 text-[12px] ${quick === x.id ? 'border-transparent bg-[var(--mg-fill2)] font-medium' : 'border-[var(--mg-separator)] text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)]'}`}>
              <span style={{ color: x.tone }}>{x.icon}</span>{x.label}<span className="tabular-nums text-[var(--mg-label3)]">{count(x.id)}</span>
            </button>
          ))}
          <span className="mx-1 h-4 w-px bg-[var(--mg-separator)]" />
          <select value={resp ?? ''} onChange={e => setResp(e.target.value || null)} aria-label="Ответственный"
            className="h-7 rounded-[7px] border border-[var(--mg-separator)] bg-transparent px-2 text-[12px] text-[var(--mg-label2)] outline-none">
            <option value="">Все ответственные</option>
            {people.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>

        {err && <p className="m-4 rounded-[8px] bg-[var(--mg-redBg)] px-3 py-2 text-[var(--mg-red)]">{err}</p>}
        {!board && !err && <p className="m-6 text-[var(--mg-label3)]">Загружаю воронку…</p>}

        {board && view === 'board' && (
          <div className="mg-scroll flex min-h-0 flex-1 gap-3 overflow-x-auto px-4 py-3">
            {cols.filter(c => inZone(c.zone)).map(col => {
              const list = shown.filter(c => c.stageId === col.id).sort((a, b) => rank(a) - rank(b))
              if (list.length === 0) return null
              const sum = list.reduce((s, c) => s + (c.price ?? 0), 0)
              return (
                <section key={col.id} className="flex w-[284px] shrink-0 flex-col">
                  <div className="mb-2 flex items-center gap-1.5 px-1">
                    <span className="h-2 w-2 rounded-full" style={{ background: ZONE_DOT[String(col.zone)] }} />
                    <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold">{col.name}</h2>
                    <span className="rounded-[5px] bg-[var(--mg-fill2)] px-1.5 text-[11px] tabular-nums text-[var(--mg-label2)]">{list.length}</span>
                  </div>
                  <div className="mg-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pb-2 pr-0.5">
                    {list.slice(0, 60).map(c => <DeskCard key={`${c.origin}${c.id}`} c={c} now={now} cls={cardCls} ai={ai} onOpen={() => setOpen(c)} />)}
                    {list.length > 60 && <p className="py-1 text-center text-[12px] text-[var(--mg-label3)]">и ещё {list.length - 60}</p>}
                  </div>
                  <div className="mt-1 border-t border-[var(--mg-separator)] px-1 pt-1.5 text-[11px] text-[var(--mg-label3)]">Сумма сделок <span className="tabular-nums text-[var(--mg-label2)]">{rub(sum)}</span></div>
                </section>
              )
            })}
          </div>
        )}

        {board && view === 'table' && (
          <div className="mg-scroll min-h-0 flex-1 overflow-auto">
            <table className="w-full min-w-[1080px] border-collapse text-left">
              <thead className="sticky top-0 z-10 bg-[var(--mg-bg)] text-[11px] font-medium text-[var(--mg-label2)]">
                <tr className="[&>th]:border-b [&>th]:border-[var(--mg-separator)] [&>th]:px-3 [&>th]:py-2 [&>th]:font-medium">
                  <th className="pl-4">Сделка</th><th className="text-right">Сумма</th><th>Этап</th><th>Следующий шаг</th><th>Срок</th><th>Ответственный</th><th>Источник</th><th className="pr-4 text-right">Без движения</th>
                </tr>
              </thead>
              <tbody>
                {[...shown].sort((a, b) => rank(a) - rank(b)).slice(0, 300).map(c => {
                  const na = nextAction(c, now)
                  return (
                    <tr key={`${c.origin}${c.id}`} onClick={() => setOpen(c)} className="cursor-pointer hover:bg-[var(--mg-fill2)] [&>td]:border-b [&>td]:border-[var(--mg-separator)] [&>td]:px-3 [&>td]:py-2">
                      <td className="max-w-[280px] truncate pl-4 font-medium">{c.name}</td>
                      <td className="text-right tabular-nums">{c.price != null ? rub(c.price) : '—'}</td>
                      <td className="max-w-[180px] truncate text-[var(--mg-label2)]"><span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ background: ZONE_DOT[String(c.zone)] }} />{c.stageName}</td>
                      <td className="max-w-[220px] truncate" style={{ color: na.tone === 'plain' ? 'var(--mg-label)' : TONE[na.tone] }}>{na.text}</td>
                      <td className="whitespace-nowrap tabular-nums text-[var(--mg-label2)]">{na.due ?? '—'}</td>
                      <td className="whitespace-nowrap"><span className="inline-flex items-center gap-1.5"><Avatar name={c.responsible} />{c.responsible ?? '—'}</span></td>
                      <td className="max-w-[160px] truncate text-[var(--mg-label2)]">{c.source ?? '—'}</td>
                      <td className="pr-4 text-right tabular-nums text-[var(--mg-label2)]">{daysSince(c.updatedAt, now)} дн.</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {shown.length > 300 && <p className="p-3 text-center text-[12px] text-[var(--mg-label3)]">Показаны первые 300 из {shown.length}</p>}
          </div>
        )}
      </main>

      {open && <Record key={`${open.origin}${open.id}`} c={open} cols={cols} now={now} ai={ai} calm={calm} onClose={() => setOpen(null)} />}
      {aiOpen && <AiPanel onClose={() => setAiOpen(false)} />}
    </div>
  )
}

function Nav({ icon, dot, label, active, count, onClick }: { icon?: React.ReactNode; dot?: string; label: string; active?: boolean; count?: number; onClick?: () => void }) {
  return (
    <button onClick={onClick} disabled={!onClick && !active} title={!onClick && !active ? 'В прототипе не открывается' : undefined}
      className={`mt-0.5 flex h-7 items-center gap-2 rounded-[7px] px-2 text-left text-[13px] ${active ? 'bg-[var(--mg-fill2)] font-medium' : 'text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)] disabled:hover:bg-transparent disabled:cursor-default'}`}>
      <span className="grid w-4 place-items-center">{icon ?? <span className="h-2 w-2 rounded-full" style={{ background: dot }} />}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count != null && <span className="text-[11px] tabular-nums text-[var(--mg-label3)]">{count}</span>}
    </button>
  )
}
const Sect = ({ children }: { children: React.ReactNode }) => <div className="mb-0.5 mt-4 px-2 text-[11px] font-medium text-[var(--mg-label3)]">{children}</div>

// Карточка на доске: строки «значок + значение», как в Attio; цвет — только у следующего шага.
function DeskCard({ c, now, cls, ai, onOpen }: { c: Card; now: number; cls: string; ai: boolean; onOpen: () => void }) {
  const na = nextAction(c, now)
  const stuck = isStuck(c.updatedAt, now)
  return (
    <button onClick={onOpen} style={{ transition: `transform .2s ${EASE}, box-shadow .2s` }}
      className={`${cls} block w-full px-3 py-2.5 text-left hover:-translate-y-px hover:shadow-[0_6px_18px_rgba(0,0,0,.08)]`}>
      <div className="text-[13px] font-semibold leading-[17px] tracking-[-.1px] [display:-webkit-box] [-webkit-line-clamp:2] [-webkit-box-orient:vertical] overflow-hidden">{c.name}</div>
      <div className="mt-2 grid gap-1 text-[12px]">
        {c.contact && <Line icon={<IconUser s={13} />}><span className="truncate">{c.contact}</span></Line>}
        <Line icon={<IconRub s={13} />}><span className="tabular-nums">{c.price != null ? rub(c.price) : <span className="text-[var(--mg-label3)]">Сумма не указана</span>}</span></Line>
        <Line icon={<span style={{ color: na.tone === 'plain' ? undefined : TONE[na.tone] }}>{na.tone === 'red' ? <IconAlert s={13} /> : na.tone === 'orange' ? <IconFlag s={13} /> : <IconCal s={13} />}</span>}>
          <span className="truncate" style={{ color: na.tone === 'plain' ? 'var(--mg-label)' : TONE[na.tone] }}>{na.text}</span>
          {na.due && <span className="ml-auto shrink-0 pl-2 tabular-nums text-[var(--mg-label3)]">{na.due}</span>}
        </Line>
      </div>
      <div className="mt-2 flex items-center gap-1.5 border-t border-[var(--mg-separator)] pt-2 text-[11px] text-[var(--mg-label2)]">
        <Avatar name={c.responsible} />
        <span className="truncate">{c.responsible ?? 'без ответственного'}</span>
        {c.source && <span className="max-w-[90px] truncate rounded-[5px] bg-[var(--mg-fill2)] px-1.5 py-px">{c.source}</span>}
        {ai && c.price != null && c.price >= 150_000 && (na.tone === 'red' || na.tone === 'orange') && <span title="Крупная сделка без живой задачи — правило, не ИИ"><Spark s={11} /></span>}
        <span className={`ml-auto flex shrink-0 items-center gap-0.5 tabular-nums ${stuck ? 'text-[var(--mg-orange)]' : 'text-[var(--mg-label3)]'}`}><IconClock s={11} />{daysSince(c.updatedAt, now)}д</span>
      </div>
    </button>
  )
}
const Line = ({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) => (
  <div className="flex min-w-0 items-center gap-1.5 text-[var(--mg-label)]"><span className="grid w-4 shrink-0 place-items-center text-[var(--mg-label3)]">{icon}</span>{children}</div>
)

// Полная карточка сделки: «Главное» плитками, лента, справа «Детали».
type Feed = { entries: FeedEntry[]; truncated: boolean }
function Record({ c, cols, now, ai, calm, onClose }: { c: Card; cols: BoardColumn[]; now: number; ai: boolean; calm: boolean; onClose: () => void }) {
  const na = nextAction(c, now)
  const [tab, setTab] = useState<'overview' | 'feed'>('overview')
  const [feed, setFeed] = useState<Feed | null>(null)
  const [feedErr, setFeedErr] = useState<string | null>(null)
  useEffect(() => {
    if (c.origin !== 'app') return
    loadJson<Feed>(`/api/crm/deals/${c.id}/feed`, { cache: 'no-store' }).then(r => { if (r.error !== null) setFeedErr(r.error); else setFeed(r.data) })
  }, [c.origin, c.id])
  const tel = c.phones[0] ? `tel:+7${c.phones[0].replace(/\D/g, '').slice(-10)}` : null
  const order = cols.map(s => s.id)
  const at = order.indexOf(c.stageId)
  const tile = calm ? 'rounded-[10px] border border-[var(--mg-separator)] bg-[var(--mg-surface)]' : 'rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)]'

  return (
    <div className="absolute inset-0 z-30">
      <div onClick={onClose} className="absolute inset-0 bg-[var(--mg-scrim)]" style={{ animation: 'mgFade .2s' }} />
      <div className="absolute bottom-3 right-3 top-3 flex w-[min(1080px,calc(100%-24px))] flex-col overflow-hidden rounded-[16px] bg-[var(--mg-bg)] shadow-[var(--mg-shadowSheet)]" style={{ animation: `mgSlide .35s ${EASE}` }}>
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-[var(--mg-separator)] px-4">
          <button onClick={onClose} aria-label="Закрыть" className="grid h-7 w-7 place-items-center rounded-[7px] text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)]"><IconX /></button>
          <span className="grid h-7 w-7 place-items-center rounded-[8px] bg-[var(--mg-fill2)]"><IconBoard s={14} /></span>
          <h2 className="min-w-0 truncate text-[16px] font-semibold tracking-[-.2px]">{c.name}</h2>
          <div className="flex-1" />
          {tel && <a href={tel} className="flex h-8 items-center gap-1.5 rounded-[8px] border border-[var(--mg-separator)] px-2.5 text-[12px] font-medium hover:bg-[var(--mg-fill2)]"><IconPhone s={14} />Позвонить</a>}
          <a href={c.url} target="_blank" rel="noreferrer" className="flex h-8 items-center gap-1.5 rounded-[8px] border border-[var(--mg-separator)] px-2.5 text-[12px] font-medium hover:bg-[var(--mg-fill2)]"><IconOpen s={14} />{c.origin === 'amo' ? 'Открыть в amoCRM' : 'Карточка сделки'}</a>
        </header>
        <div className="flex min-h-0 flex-1">
          <div className="mg-scroll min-w-0 flex-1 overflow-y-auto px-5 pb-6">
            <nav className="sticky top-0 z-10 -mx-5 mb-4 flex gap-4 border-b border-[var(--mg-separator)] bg-[var(--mg-bg)] px-5">
              {([['overview', 'Обзор'], ['feed', 'Лента']] as const).map(([k, l]) => (
                <button key={k} onClick={() => setTab(k)} className={`relative py-2.5 text-[13px] ${tab === k ? 'font-semibold' : 'text-[var(--mg-label2)]'}`}>{l}{tab === k && <span className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-[var(--mg-tint)]" />}</button>
              ))}
              <span title="В прототипе не открывается" className="py-2.5 text-[13px] text-[var(--mg-label3)]">Задачи</span>
              <span title="В прототипе не открывается" className="py-2.5 text-[13px] text-[var(--mg-label3)]">Расчёты и КП</span>
            </nav>

            {tab === 'overview' && (
              <>
                <h3 className="mb-2 text-[12px] font-medium text-[var(--mg-label2)]">Главное</h3>
                <div className="grid grid-cols-3 gap-2.5">
                  <Tile cls={tile} label="Сумма" icon={<IconRub s={13} />}><span className="text-[18px] font-semibold tabular-nums tracking-[-.3px]">{c.price != null ? rub(c.price) : '—'}</span></Tile>
                  <Tile cls={tile} label="Этап" icon={<IconBoard s={13} />}>
                    <span className="block truncate text-[14px] font-medium">{c.stageName}</span>
                    <span className="mt-2 flex gap-[3px]">{order.map((id, i) => <span key={id} className="h-[4px] flex-1 rounded-full" style={{ background: i < at ? ZONE_DOT[String(cols[i].zone)] : i === at ? 'var(--mg-tint)' : 'var(--mg-fill2)', opacity: i < at ? 0.45 : 1 }} />)}</span>
                  </Tile>
                  <Tile cls={tile} label="Ответственный" icon={<IconUser s={13} />}><span className="flex items-center gap-1.5 text-[14px] font-medium"><Avatar name={c.responsible} />{c.responsible ?? '—'}</span></Tile>
                  <Tile cls={tile} label="Следующий шаг" icon={<IconCal s={13} />} tint={na.tone === 'plain' ? undefined : TONE[na.tone]}>
                    <span className="block truncate text-[14px] font-medium" style={{ color: na.tone === 'plain' ? undefined : TONE[na.tone] }}>{na.text}</span>
                    <span className="text-[12px] text-[var(--mg-label2)]">{na.due ?? 'срок не задан'}</span>
                  </Tile>
                  <Tile cls={tile} label="Клиент" icon={<IconUser s={13} />}><span className="block truncate text-[14px] font-medium">{c.contact ?? '—'}</span>{c.phones[0] && <span className="text-[12px] tabular-nums text-[var(--mg-label2)]">{c.phones[0]}</span>}</Tile>
                  <Tile cls={tile} label="Без движения" icon={<IconClock s={13} />} tint={isStuck(c.updatedAt, now) ? 'var(--mg-orange)' : undefined}><span className="text-[14px] font-medium">{daysSince(c.updatedAt, now)} дн.</span><span className="block text-[12px] text-[var(--mg-label2)]">изменена {fmtDue(c.updatedAt, now)}</span></Tile>
                </div>

                {ai && (
                  <div className="mt-4 rounded-[14px] p-px" style={{ background: 'linear-gradient(120deg,var(--mg-ai1),var(--mg-ai2),var(--mg-ai3))' }}>
                    <div className="flex items-center gap-2 rounded-[13px] bg-[var(--mg-surface)] px-3.5 py-3">
                      <Spark />
                      <span className="text-[13px] font-medium">ИИ по сделке</span>
                      <span className="text-[12px] text-[var(--mg-label2)]">разбор переписки, риски, черновик ответа</span>
                      <span className="ml-auto rounded-full bg-[var(--mg-fill2)] px-2 py-px text-[11px] text-[var(--mg-label2)]">прототип — агент не подключён</span>
                    </div>
                  </div>
                )}

                <h3 className="mb-2 mt-5 text-[12px] font-medium text-[var(--mg-label2)]">Лента</h3>
                <FeedList c={c} feed={feed} err={feedErr} limit={6} />
              </>
            )}
            {tab === 'feed' && <FeedList c={c} feed={feed} err={feedErr} limit={200} />}
          </div>

          <aside className="mg-scroll w-[320px] shrink-0 overflow-y-auto border-l border-[var(--mg-separator)] px-4 py-3">
            <h3 className="mb-2 text-[12px] font-medium text-[var(--mg-label2)]">Детали</h3>
            <dl className="grid grid-cols-[110px_1fr] gap-x-2 gap-y-2.5 text-[12px]">
              <Dt icon={<IconBoard s={12} />}>Название</Dt><dd className="min-w-0 break-words">{c.name}</dd>
              <Dt icon={<IconUser s={12} />}>Клиент</Dt><dd className="min-w-0 truncate">{c.contact ?? '—'}</dd>
              <Dt icon={<IconPhone s={12} />}>Телефон</Dt><dd className="tabular-nums">{c.phones.join(', ') || '—'}</dd>
              <Dt icon={<IconFlag s={12} />}>Источник</Dt><dd>{c.source ?? '—'}</dd>
              <Dt icon={<IconHome s={12} />}>Изделие</Dt><dd className="min-w-0 break-words">{c.product ?? '—'}</dd>
              <Dt icon={<IconHash s={12} />}>№ заказа</Dt><dd>{c.orderNo ?? '—'}</dd>
              <Dt icon={<IconUser s={12} />}>Завёл</Dt><dd>{c.createdBy ?? '—'}</dd>
              <Dt icon={<IconCal s={12} />}>Создана</Dt><dd>{fmtDue(c.createdAt, now)}</dd>
              <Dt icon={<IconTag s={12} />}>Теги</Dt>
              <dd className="flex flex-wrap gap-1">{c.tags.length ? c.tags.map(t => <span key={t} className="rounded-[5px] bg-[var(--mg-fill2)] px-1.5 py-px text-[11px] text-[var(--mg-label2)]">{t}</span>) : '—'}</dd>
            </dl>
            <p className="mt-4 text-[11px] leading-[15px] text-[var(--mg-label3)]">{c.origin === 'amo' ? 'Сделка из amoCRM: здесь только чтение, правки — в amo.' : 'Сделка приложения. В прототипе поля не редактируются.'}</p>
          </aside>
        </div>
      </div>
    </div>
  )
}

function Tile({ cls, label, icon, tint, children }: { cls: string; label: string; icon: React.ReactNode; tint?: string; children: React.ReactNode }) {
  return (
    <div className={`${cls} min-w-0 px-3 py-2.5`} style={tint ? { background: `color-mix(in srgb, ${tint} 8%, var(--mg-surface))` } : undefined}>
      <div className="mb-1.5 flex items-center justify-between text-[11px] text-[var(--mg-label2)]">{label}<span className="text-[var(--mg-label3)]">{icon}</span></div>
      {children}
    </div>
  )
}
const Dt = ({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) => <dt className="flex items-center gap-1.5 text-[var(--mg-label2)]"><span className="text-[var(--mg-label3)]">{icon}</span>{children}</dt>

const CHANNEL: Record<string, string> = { whatsapp: 'WhatsApp', telegram: 'Telegram', max: 'MAX', avito: 'Авито', phone: 'Звонок', email: 'Почта' }
function FeedList({ c, feed, err, limit }: { c: Card; feed: Feed | null; err: string | null; limit: number }) {
  if (c.origin === 'amo') return <p className="rounded-[10px] bg-[var(--mg-fill2)] px-3 py-2.5 text-[12px] text-[var(--mg-label2)]">У сделок amoCRM лента — в amo. <a href={c.url} target="_blank" rel="noreferrer" className="text-[var(--mg-blue)]">Открыть</a>. Когда розница переедет в приложение, здесь будут звонки, переписка и смены этапа.</p>
  if (err) return <p className="text-[12px] text-[var(--mg-red)]">{err}</p>
  if (!feed) return <p className="text-[12px] text-[var(--mg-label3)]">Загружаю ленту…</p>
  const items = [...feed.entries].reverse().slice(0, limit)
  if (items.length === 0) return <p className="text-[12px] text-[var(--mg-label3)]">Событий пока нет.</p>
  return (
    <ol className="relative ml-2 border-l border-[var(--mg-separator)]">
      {items.map(e => (
        <li key={e.key} className="relative pb-3 pl-4">
          <span className="absolute -left-[4.5px] top-1.5 h-2 w-2 rounded-full border-2 border-[var(--mg-bg)] bg-[var(--mg-label3)]" />
          {e.type === 'stage'
            ? <div className="text-[12px]"><span className="font-medium">{e.item.by_name ?? 'Система'}</span> <span className="text-[var(--mg-label2)]">сменил этап</span> {e.item.from_stage ? `${e.item.from_stage} → ` : ''}<span className="font-medium">{e.item.to_stage}</span></div>
            : <div className="text-[12px]">
                <span className="font-medium">{e.item.direction === 'in' ? 'Клиент' : (e.item.author_name ?? 'Менеджер')}</span>{' '}
                <span className="text-[var(--mg-label2)]">{e.item.kind === 'call' ? 'звонок' : e.item.kind === 'message' ? `· ${CHANNEL[e.item.channel ?? ''] ?? 'сообщение'}` : 'система'}</span>
                {e.item.text && <p className="mt-0.5 line-clamp-2 text-[var(--mg-label)]">{e.item.text}</p>}
              </div>}
          <div className="text-[11px] text-[var(--mg-label3)]">{new Date(e.at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' })}</div>
        </li>
      ))}
    </ol>
  )
}

function AiPanel({ onClose }: { onClose: () => void }) {
  const ask = ['Какие сделки потеряем на этой неделе и почему?', 'Кто из менеджеров не ответил клиентам сегодня?', 'Где деньги: оплачено, ждём, просрочено', 'Что в цехе горит по срокам?']
  const heads = ['Продажи', 'Финансы', 'Производство', 'Реализация']
  return (
    <aside className="absolute bottom-3 right-3 top-3 z-40 flex w-[380px] flex-col overflow-hidden rounded-[16px] border border-[var(--mg-glassBorder)] shadow-[var(--mg-shadowSheet)] backdrop-blur-2xl [background:var(--mg-glass)]" style={{ animation: `mgSlide .35s ${EASE}` }}>
      <header className="flex items-center gap-2 border-b border-[var(--mg-separator)] px-4 py-3">
        <Spark /><span className="text-[14px] font-semibold">Спросить ИИ</span>
        <span className="rounded-full bg-[var(--mg-fill2)] px-2 py-px text-[10px] text-[var(--mg-label2)]">прототип</span>
        <div className="flex-1" /><button onClick={onClose} aria-label="Закрыть" className="grid h-7 w-7 place-items-center rounded-[7px] text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)]"><IconX /></button>
      </header>
      <div className="flex gap-1 border-b border-[var(--mg-separator)] px-3 py-2">
        {heads.map((h, i) => <span key={h} className={`rounded-full px-2.5 py-1 text-[11px] ${i === 0 ? 'bg-[var(--mg-tint)] text-[var(--mg-onTint)]' : 'bg-[var(--mg-fill2)] text-[var(--mg-label2)]'}`}>{h}</span>)}
      </div>
      <div className="mg-scroll flex-1 overflow-y-auto px-4 py-4">
        <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full" style={{ background: 'conic-gradient(from 0deg,var(--mg-ai1),var(--mg-ai2),var(--mg-ai3),var(--mg-ai4),var(--mg-ai1))' }}><span className="grid h-[52px] w-[52px] place-items-center rounded-full bg-[var(--mg-surface)]"><Spark s={22} /></span></div>
        <p className="mb-4 text-center text-[12px] text-[var(--mg-label2)]">Здесь будет разговор с ИИ-руководителем выбранного направления — из любого раздела, с контекстом открытой сделки.</p>
        <div className="mb-1.5 text-[11px] font-medium text-[var(--mg-label3)]">Примеры вопросов</div>
        <div className="grid gap-1.5">{ask.map(q => <span key={q} className="rounded-[10px] border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-3 py-2 text-[12px] text-[var(--mg-label2)]">{q}</span>)}</div>
      </div>
      <div className="border-t border-[var(--mg-separator)] p-3">
        <input disabled placeholder="Агент ещё не подключён" className="h-9 w-full rounded-[10px] bg-[var(--mg-fill2)] px-3 text-[13px] outline-none placeholder:text-[var(--mg-label3)]" />
        <p className="mt-1.5 text-center text-[10px] text-[var(--mg-label3)]">Вопрос никуда не отправляется</p>
      </div>
    </aside>
  )
}

function IconUser({ s }: IP) { return <I s={s}><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></I> }
function IconHome({ s }: IP) { return <I s={s}><path d="M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6h-6v6H4a1 1 0 01-1-1z" /></I> }
function IconRub({ s }: IP) { return <I s={s}><path d="M8 20V4h6a4 4 0 010 8H6M6 16h9" /></I> }
function IconClock({ s }: IP) { return <I s={s}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></I> }
function IconHash({ s }: IP) { return <I s={s}><path d="M5 9h15M4 15h15M10 3L8 21M16 3l-2 18" /></I> }
function IconTag({ s }: IP) { return <I s={s}><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.5" cy="8" r="1.2" /></I> }
