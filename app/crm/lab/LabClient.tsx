'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { BoardCard, BoardColumn } from '@/lib/crm/pipelineBoard'
import { isStuck } from '@/lib/crm/stuckDeals'
import { loadJson } from '@/lib/toast'
import { EASE, themeVars, type Theme } from '@/lib/design/tokens'

// Тестовая страница редизайна (08.12): три прототипа мобильной воронки на живых данных
// /api/crm/pipeline (только чтение). Действующие экраны не трогает. ИИ здесь не работает —
// места под ИИ помечены «прототип», цифры сводки считает код по данным воронки.

type Variant = 'calm' | 'glass' | 'ai'
type View = 'list' | 'board'
type Quick = 'all' | 'late' | 'today' | 'none' | 'stuck'
type Sort = 'due' | 'price' | 'updated'
type Board = { columns: BoardColumn[]; seeAll?: boolean }
type Card = BoardCard & { stageName: string; zone: 1 | 2 | 3 | null; closed: boolean }

const VARIANTS: { id: Variant; name: string; short: string; about: string }[] = [
  { id: 'calm', name: 'A · Тихий', short: 'A', about: 'Ближе всего к iOS «Настройкам» и Linear: сгруппированные списки, графитовый текст, цвет только у проблем. Максимум информации на экране, минимум декора.' },
  { id: 'glass', name: 'B · Стекло', short: 'B', about: 'iOS 26 / Liquid Glass: плитки-фильтры как в «Напоминаниях», карточки-острова, плавающая стеклянная панель снизу и отдельная кнопка поиска под большой палец.' },
  { id: 'ai', name: 'C · Интеллект', short: 'C', about: 'Тот же стеклянный язык плюс слой Apple Intelligence: сводка сверху, сигналы в карточках, кнопка ✦ «Спросить» из любой точки. ИИ пока не подключён — места помечены.' },
]

const ZONES: { id: 0 | 1 | 2 | 3 | -1; label: string }[] = [
  { id: 0, label: 'Все' }, { id: 1, label: 'Квалификация' }, { id: 2, label: 'Продажа' }, { id: 3, label: 'Производство' }, { id: -1, label: 'Вне зон' },
]

const MSK = 'Europe/Moscow'
const rub = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`
const dayKey = (ms: number) => new Date(ms + 3 * 3600_000).toISOString().slice(0, 10)
const hm = (ms: number) => new Date(ms).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: MSK })

function fmtDue(iso: string | null, now: number): string | null {
  if (!iso) return null
  const t = Date.parse(iso)
  const d = Math.round((Date.parse(dayKey(t)) - Date.parse(dayKey(now))) / 86_400_000)
  if (d === 0) return `сегодня, ${hm(t)}`
  if (d === 1) return `завтра, ${hm(t)}`
  if (d === -1) return 'вчера'
  if (d < -1) return `${-d} дн. назад`
  return new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: MSK })
}

type Tone = 'red' | 'orange' | 'plain' | 'blue'
function nextAction(c: Card, now: number): { text: string; due: string | null; tone: Tone } {
  const due = fmtDue(c.taskAt, now)
  if (c.closed) return { text: c.lossReason ? `Закрыта: ${c.lossReason}` : 'Сделка закрыта', due: null, tone: 'plain' }
  if (c.taskState === 'late') return { text: c.nextTitle ?? 'Задача просрочена', due, tone: 'red' }
  if (c.taskState === 'today') return { text: c.nextTitle ?? 'Задача на сегодня', due, tone: 'blue' }
  if (c.taskState === 'future') return { text: c.nextTitle ?? 'Задача запланирована', due, tone: 'plain' }
  return { text: 'Нет следующего шага', due: null, tone: 'orange' }
}

const initials = (n: string | null) => (n ?? '—').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || '—'
const daysSince = (iso: string, now: number) => Math.floor((now - Date.parse(iso)) / 86_400_000)
const TONE: Record<Tone, string> = { red: 'var(--mg-red)', orange: 'var(--mg-orange)', blue: 'var(--mg-blue)', plain: 'var(--mg-label2)' }

export default function LabClient() {
  const [variant, setVariant] = useState<Variant>('glass')
  const [theme, setTheme] = useState<Theme>('light')
  const [board, setBoard] = useState<Board | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    loadJson<Board>('/api/crm/pipeline', { cache: 'no-store' }).then(r => {
      if (r.error !== null) { setErr(r.error); return }
      setBoard(r.data); setNow(Date.now())
    })
  }, [])

  const v = VARIANTS.find(x => x.id === variant)!
  return (
    <div className="fixed inset-0 z-[60] overflow-auto bg-[#e9e9ee] text-[#1c1c1e] md:flex md:items-center md:justify-center md:gap-10 md:p-8" style={{ fontFamily: themeVars('light').fontFamily }}>
      <aside className="hidden w-[320px] shrink-0 md:block">
        <div className="text-[13px] font-medium uppercase tracking-[.6px] text-[#8e8e93]">M-Glass OS · лаборатория</div>
        <h1 className="mt-1 text-[28px] font-bold leading-[34px] tracking-[.3px]">Мобильная воронка</h1>
        <p className="mt-2 text-[15px] leading-[20px] text-[#3c3c43b3]">Три концепции на живых данных amo (только чтение). Действующая CRM не меняется. Нажмите на сделку, зажмите её, откройте фильтр, переключите «список / канбан».</p>
        <div className="mt-5 flex flex-col gap-2">
          {VARIANTS.map(x => (
            <button key={x.id} onClick={() => setVariant(x.id)}
              className={`rounded-2xl px-4 py-3 text-left transition-colors ${variant === x.id ? 'bg-white shadow-[0_2px_10px_rgba(0,0,0,0.08)]' : 'hover:bg-white/60'}`}>
              <div className="text-[17px] font-semibold">{x.name}</div>
              {variant === x.id && <div className="mt-1 text-[14px] leading-[19px] text-[#3c3c43b3]">{x.about}</div>}
            </button>
          ))}
        </div>
        <div className="mt-5 inline-flex rounded-[9px] bg-[#7878801f] p-[2px] text-[13px] font-medium">
          {(['light', 'dark'] as Theme[]).map(t => (
            <button key={t} onClick={() => setTheme(t)} className={`rounded-[7px] px-4 py-1 ${theme === t ? 'bg-white shadow-[0_3px_8px_rgba(0,0,0,0.12)]' : ''}`}>{t === 'light' ? 'Светлая' : 'Тёмная'}</button>
          ))}
        </div>
        <p className="mt-5 text-[12px] leading-[16px] text-[#8e8e93]">Кнопки ИИ — места под будущих агентов, сейчас ничего не делают. Сводка и сигналы посчитаны кодом по данным воронки. Звонок и «Открыть в amo» — настоящие ссылки, ничего не записывают.</p>
      </aside>

      {/* Рамка iPhone на компьютере; на телефоне — во весь экран. */}
      <div className="relative h-[100dvh] w-full md:h-[min(852px,calc(100dvh-40px))] md:w-[393px] md:shrink-0 md:overflow-hidden md:rounded-[55px] md:border-[10px] md:border-[#1c1c1e] md:shadow-[0_30px_80px_rgba(0,0,0,0.25)]">
        <Proto key={variant} variant={variant} theme={theme} board={board} err={err} now={now} />
        <div className="absolute left-1/2 top-[calc(env(safe-area-inset-top)+6px)] z-[80] flex -translate-x-1/2 items-center gap-1 rounded-full bg-black/70 p-1 text-[12px] font-semibold text-white backdrop-blur md:hidden">
          {VARIANTS.map(x => <button key={x.id} onClick={() => setVariant(x.id)} className={`h-6 w-7 rounded-full ${variant === x.id ? 'bg-white text-black' : ''}`}>{x.short}</button>)}
          <button onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label="Тема" className="h-6 w-7 rounded-full">{theme === 'light' ? '☾' : '☀'}</button>
        </div>
      </div>
      <p className="px-4 pb-6 pt-3 text-center text-[12px] text-[#8e8e93] md:hidden">{v.about}</p>
    </div>
  )
}

// ——— Прототип ———

function Proto({ variant, theme, board, err, now }: { variant: Variant; theme: Theme; board: Board | null; err: string | null; now: number }) {
  const glass = variant !== 'calm'
  const ai = variant === 'ai'
  const [view, setView] = useState<View>('list')
  const [zone, setZone] = useState<0 | 1 | 2 | 3 | -1>(0)
  const [stage, setStage] = useState<number | 'all'>('all')
  const [quick, setQuick] = useState<Quick>('all')
  const [q, setQ] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [resp, setResp] = useState<string | null>(null)
  const [sort, setSort] = useState<Sort>('due')
  const [showClosed, setShowClosed] = useState(false)
  const [sheet, setSheet] = useState<null | { kind: 'deal'; card: Card } | { kind: 'filter' } | { kind: 'ai' }>(null)
  const [menu, setMenu] = useState<null | { card: Card; y: number }>(null)
  const frame = useRef<HTMLDivElement>(null)

  const all: Card[] = useMemo(() => (board?.columns ?? [])
    .filter(c => showClosed || c.kind === 'open')
    .flatMap(c => c.cards.map(card => ({ ...card, stageName: c.name, zone: c.zone, closed: c.kind !== 'open' }))), [board, showClosed])

  const stages = useMemo(() => (board?.columns ?? []).filter(c => (showClosed || c.kind === 'open') && (zone === 0 || (zone === -1 ? c.zone == null : c.zone === zone))), [board, zone, showClosed])
  const people = useMemo(() => [...new Set(all.map(c => c.responsible ?? '—'))].sort(), [all])

  const matchQuick = (c: Card, k: Quick) => k === 'all' ? true
    : k === 'stuck' ? !c.closed && isStuck(c.updatedAt, now)
    : k === 'none' ? !c.closed && c.taskState === 'none'
    : c.taskState === k
  const base = all.filter(c => (zone === 0 || (zone === -1 ? c.zone == null : c.zone === zone))
    && (!resp || (c.responsible ?? '—') === resp)
    && (!q.trim() || [c.name, c.contact, c.orderNo, ...c.phones].some(s => s?.toLowerCase().includes(q.trim().toLowerCase()))))
  const counts = { all: base.length, late: base.filter(c => matchQuick(c, 'late')).length, today: base.filter(c => matchQuick(c, 'today')).length, none: base.filter(c => matchQuick(c, 'none')).length, stuck: base.filter(c => matchQuick(c, 'stuck')).length }
  const shown = base.filter(c => matchQuick(c, quick) && (stage === 'all' || c.stageId === stage))
  const sorted = [...shown].sort((a, b) => sort === 'price' ? (b.price ?? 0) - (a.price ?? 0)
    : sort === 'updated' ? b.updatedAt.localeCompare(a.updatedAt)
    : rank(a) - rank(b) || (a.taskAt ?? '9').localeCompare(b.taskAt ?? '9'))
  const filtersOn = (resp ? 1 : 0) + (showClosed ? 1 : 0) + (sort !== 'due' ? 1 : 0)

  const open = (card: Card) => { setMenu(null); setSheet({ kind: 'deal', card }) }
  const press = usePress((card, y) => setMenu({ card, y: Math.min(y - (frame.current?.getBoundingClientRect().top ?? 0), (frame.current?.clientHeight ?? 700) - 260) }))

  const surface = theme === 'dark' ? 'dark' : 'light'
  return (
    <div ref={frame} data-theme={surface} style={themeVars(theme)}
      className="relative flex h-full flex-col overflow-hidden bg-[var(--mg-bg)] text-[var(--mg-label)] antialiased [&_button]:cursor-pointer">
      <style>{`
        @keyframes mgUp{from{transform:translateY(100%)}to{transform:none}}
        @keyframes mgFade{from{opacity:0}to{opacity:1}}
        @keyframes mgPop{from{opacity:0;transform:scale(.92)}to{opacity:1;transform:none}}
        @keyframes mgGlow{0%{background-position:0% 50%}100%{background-position:200% 50%}}
        .mg-scroll{scrollbar-width:none}.mg-scroll::-webkit-scrollbar{display:none}
      `}</style>

      {/* Шапка */}
      <header className={`z-10 shrink-0 px-4 pb-2 pt-[calc(env(safe-area-inset-top)+44px)] md:pt-[54px] ${glass ? 'bg-[var(--mg-bg)]' : 'bg-[var(--mg-bg)]'}`}>
        <div className="flex items-center justify-between">
          <span className="text-[17px] text-[var(--mg-label2)]">{board ? `${all.filter(c => !c.closed).length} открытых` : ' '}</span>
          <div className="flex items-center gap-2">
            <Segmented value={view} onChange={setView} items={[['list', <IconList key="l" />], ['board', <IconBoard key="b" />]]} glass={glass} />
            <RoundBtn glass={glass} onClick={() => setSheet({ kind: 'filter' })} label="Фильтр" dot={filtersOn > 0}><IconFilter /></RoundBtn>
          </div>
        </div>
        <h1 className="mt-1 text-[34px] font-bold leading-[41px] tracking-[.37px]">Воронка</h1>
        {(!glass || searchOpen) && (
          <label className="mt-2 flex h-9 items-center gap-1.5 rounded-[10px] bg-[var(--mg-fill2)] px-2 text-[17px] text-[var(--mg-label3)]">
            <IconSearch />
            <input value={q} onChange={e => setQ(e.target.value)} autoFocus={searchOpen} placeholder="Сделка, клиент, телефон, № заказа"
              className="min-w-0 flex-1 bg-transparent text-[var(--mg-label)] outline-none placeholder:text-[var(--mg-label3)]" />
            {q && <button onClick={() => setQ('')} aria-label="Очистить" className="text-[var(--mg-label3)]">✕</button>}
          </label>
        )}
      </header>

      <main className="mg-scroll relative min-h-0 flex-1 overflow-y-auto pb-[120px]">
        {err && <p className="mx-4 rounded-xl bg-[var(--mg-redBg)] px-3 py-2 text-[15px] text-[var(--mg-red)]">{err}</p>}
        {!board && !err && <Skeleton glass={glass} />}
        {board && (
          <>
            {ai && <AiBrief counts={counts} top={base.filter(c => !c.closed && c.taskState === 'none').sort((a, b) => (b.price ?? 0) - (a.price ?? 0))[0] ?? null} onOpen={open} onQuick={setQuick} />}
            {glass ? <Tiles counts={counts} quick={quick} onQuick={setQuick} dark={theme === 'dark'} />
              : <QuickRow counts={counts} quick={quick} onQuick={setQuick} />}

            {/* Зона → этап */}
            <div className="mg-scroll mt-3 flex gap-1.5 overflow-x-auto px-4">
              {ZONES.map(z => (
                <button key={z.id} onClick={() => { setZone(z.id); setStage('all') }}
                  className={`h-8 shrink-0 rounded-full px-3.5 text-[15px] font-medium transition-colors ${zone === z.id ? 'bg-[var(--mg-tint)] text-[var(--mg-onTint)]' : 'bg-[var(--mg-fill2)] text-[var(--mg-label)]'}`}>{z.label}</button>
              ))}
            </div>
            {view === 'list' && (
              <div className="mg-scroll mt-2 flex gap-4 overflow-x-auto border-b border-[var(--mg-separator)] px-4">
                {[{ id: 'all' as const, name: 'Все этапы' }, ...stages].map(s => {
                  const n = s.id === 'all' ? base.filter(c => matchQuick(c, quick)).length : base.filter(c => c.stageId === s.id && matchQuick(c, quick)).length
                  const on = stage === s.id
                  if (n === 0 && !on && s.id !== 'all') return null
                  return (
                    <button key={s.id} onClick={() => setStage(s.id)} className={`relative shrink-0 whitespace-nowrap py-2 text-[15px] ${on ? 'font-semibold text-[var(--mg-label)]' : 'text-[var(--mg-label2)]'}`}>
                      {s.name} <span className="tabular-nums text-[var(--mg-label3)]">{n}</span>
                      {on && <span className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-[var(--mg-tint)]" />}
                    </button>
                  )
                })}
              </div>
            )}

            {view === 'list'
              ? <ListView variant={variant} cards={sorted} now={now} showStage={stage === 'all'} onOpen={open} press={press} />
              : <BoardView variant={variant} stages={stages} cards={base.filter(c => matchQuick(c, quick))} now={now} onOpen={open} press={press} sort={(a, b) => rank(a) - rank(b)} />}
            {sorted.length === 0 && view === 'list' && <p className="px-6 py-12 text-center text-[15px] text-[var(--mg-label3)]">Здесь пусто. Снимите фильтр или выберите другой этап.</p>}
          </>
        )}
      </main>

      <TabBar variant={variant} onSearch={() => setSearchOpen(s => !s)} onAi={() => setSheet({ kind: 'ai' })} />

      {menu && <ContextMenu card={menu.card} y={menu.y} now={now} onClose={() => setMenu(null)} onOpen={() => open(menu.card)} />}
      {sheet?.kind === 'deal' && <DealSheet card={sheet.card} now={now} ai={ai} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'filter' && (
        <Sheet title="Фильтр" onClose={() => setSheet(null)}>
          <Group title="Сортировка">
            {([['due', 'По сроку задачи — сначала горящие'], ['price', 'По сумме сделки'], ['updated', 'По последнему изменению']] as [Sort, string][]).map(([k, l]) => (
              <Row key={k} onClick={() => setSort(k)} right={sort === k ? <Check /> : null}>{l}</Row>
            ))}
          </Group>
          <Group title="Ответственный">
            <Row onClick={() => setResp(null)} right={!resp ? <Check /> : null}>Все сотрудники</Row>
            {people.map(p => <Row key={p} onClick={() => setResp(p)} right={resp === p ? <Check /> : null}><Avatar name={p} /> {p}</Row>)}
          </Group>
          <Group>
            <Row onClick={() => setShowClosed(s => !s)} right={<Switch on={showClosed} />}>Показывать закрытые сделки</Row>
          </Group>
          <button onClick={() => { setResp(null); setSort('due'); setShowClosed(false); setQuick('all') }} className="mx-auto mb-2 mt-1 block text-[17px] text-[var(--mg-red)]">Сбросить всё</button>
        </Sheet>
      )}
      {sheet?.kind === 'ai' && <AiSheet onClose={() => setSheet(null)} />}
    </div>
  )
}

const rank = (c: Card) => (c.taskState === 'late' ? 0 : c.taskState === 'today' ? 1 : c.taskState === 'none' ? 2 : 3)

// Долгое нажатие → контекстное меню; короткое → карточка. Правая кнопка мыши — то же меню.
function usePress(onLong: (c: Card, y: number) => void) {
  const t = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fired = useRef(false)
  return (card: Card) => ({
    onPointerDown: (e: React.PointerEvent) => { fired.current = false; const y = e.clientY; t.current = setTimeout(() => { fired.current = true; navigator.vibrate?.(8); onLong(card, y) }, 450) },
    onPointerUp: () => { if (t.current) clearTimeout(t.current) },
    onPointerLeave: () => { if (t.current) clearTimeout(t.current) },
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); onLong(card, e.clientY) },
    wasLong: () => fired.current,
  })
}
type Press = ReturnType<typeof usePress>

// ——— Сводка и быстрые фильтры ———

type Counts = Record<Quick, number>
const QUICK: { id: Quick; label: string; tone: string; icon: React.ReactNode }[] = [
  { id: 'late', label: 'Просрочено', tone: 'red', icon: <IconAlert /> },
  { id: 'today', label: 'Сегодня', tone: 'blue', icon: <IconCal /> },
  { id: 'none', label: 'Без шага', tone: 'orange', icon: <IconFlag /> },
  { id: 'stuck', label: 'Без движения 14+', tone: 'gray', icon: <IconPause /> },
]

function Tiles({ counts, quick, onQuick, dark }: { counts: Counts; quick: Quick; onQuick: (q: Quick) => void; dark: boolean }) {
  const bg: Record<string, string> = dark
    ? { red: 'linear-gradient(145deg,#a8323a,#7a1f26)', blue: 'linear-gradient(145deg,#2f6fd6,#1d4e9e)', orange: 'linear-gradient(145deg,#c77a1c,#93560f)', gray: 'linear-gradient(145deg,#4a4a4f,#333336)' }
    : { red: 'linear-gradient(145deg,#ef8d8f,#e06a6e)', blue: 'linear-gradient(145deg,#7fb0f2,#5b91e6)', orange: 'linear-gradient(145deg,#f3c37d,#eaa954)', gray: 'linear-gradient(145deg,#a6a6ad,#8a8a92)' }
  return (
    <div className="grid grid-cols-2 gap-2.5 px-4 pt-1">
      {QUICK.map(x => {
        const on = quick === x.id
        return (
          <button key={x.id} onClick={() => onQuick(on ? 'all' : x.id)} aria-pressed={on}
            style={{ background: bg[x.tone], transition: `transform .2s ${EASE}, box-shadow .2s` }}
            className={`relative h-[76px] overflow-hidden rounded-[18px] p-3 text-left text-white active:scale-[.97] ${on ? 'shadow-[0_0_0_3px_var(--mg-bg),0_0_0_5px_var(--mg-tint)]' : 'shadow-[0_1px_0_rgba(255,255,255,.35)_inset]'}`}>
            <span className="absolute inset-0 bg-[linear-gradient(180deg,rgba(255,255,255,.22),rgba(255,255,255,0)_60%)]" />
            <span className="relative flex items-start justify-between">
              <span className="grid h-7 w-7 place-items-center rounded-full bg-white/25">{x.icon}</span>
              <span className="text-[26px] font-bold leading-none tabular-nums">{counts[x.id]}</span>
            </span>
            <span className="relative mt-2.5 block text-[15px] font-semibold">{x.label}</span>
          </button>
        )
      })}
    </div>
  )
}

function QuickRow({ counts, quick, onQuick }: { counts: Counts; quick: Quick; onQuick: (q: Quick) => void }) {
  const col: Record<string, string> = { red: 'var(--mg-red)', blue: 'var(--mg-blue)', orange: 'var(--mg-orange)', gray: 'var(--mg-label2)' }
  return (
    <div className="mx-4 grid grid-cols-4 overflow-hidden rounded-[12px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)]">
      {QUICK.map((x, i) => {
        const on = quick === x.id
        return (
          <button key={x.id} onClick={() => onQuick(on ? 'all' : x.id)} aria-pressed={on}
            className={`px-2 py-2.5 text-left ${i ? 'border-l border-[var(--mg-separator)]' : ''} ${on ? 'bg-[var(--mg-fill2)]' : ''}`}>
            <div className="text-[22px] font-semibold leading-[26px] tabular-nums" style={{ color: counts[x.id] && x.id !== 'stuck' ? col[x.tone] : 'var(--mg-label)' }}>{counts[x.id]}</div>
            <div className="truncate text-[12px] text-[var(--mg-label2)]">{x.label}</div>
          </button>
        )
      })}
    </div>
  )
}

function AiBrief({ counts, top, onOpen, onQuick }: { counts: Counts; top: Card | null; onOpen: (c: Card) => void; onQuick: (q: Quick) => void }) {
  return (
    <div className="mx-4 mb-3 rounded-[20px] p-[1.5px]" style={{ background: 'linear-gradient(90deg,var(--mg-ai1),var(--mg-ai2),var(--mg-ai3),var(--mg-ai4),var(--mg-ai1))', backgroundSize: '200% 100%', animation: 'mgGlow 8s linear infinite' }}>
      <div className="rounded-[19px] bg-[var(--mg-surface)] px-3.5 py-3">
        <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--mg-label2)]"><Spark /> Сводка на сейчас</div>
        <p className="mt-1 text-[16px] leading-[21px]">
          <button onClick={() => onQuick('late')} className="font-semibold text-[var(--mg-red)]">{counts.late} просрочено</button>,{' '}
          <button onClick={() => onQuick('none')} className="font-semibold text-[var(--mg-orange)]">{counts.none} без следующего шага</button>,{' '}
          <button onClick={() => onQuick('stuck')} className="font-semibold">{counts.stuck} стоят 14+ дней</button>.
          {top && <> Крупнейшая без шага — <button onClick={() => onOpen(top)} className="font-semibold underline decoration-[var(--mg-separator)] underline-offset-2">{top.name}</button>{top.price ? `, ${rub(top.price)}` : ''}.</>}
        </p>
        <p className="mt-1.5 text-[11px] text-[var(--mg-label3)]">Посчитано правилами по воронке. Выводы ИИ-руководителя продаж появятся здесь после подключения агента.</p>
      </div>
    </div>
  )
}

// ——— Карточки ———

function Signals({ c, now }: { c: Card; now: number }) {
  const stuck = !c.closed && isStuck(c.updatedAt, now)
  if (!stuck) return null
  return <span className="rounded-full bg-[var(--mg-fill2)] px-1.5 py-px text-[11px] font-medium text-[var(--mg-label2)]">{daysSince(c.updatedAt, now)} дн. без движения</span>
}

function ListView({ variant, cards, now, showStage, onOpen, press }: { variant: Variant; cards: Card[]; now: number; showStage: boolean; onOpen: (c: Card) => void; press: Press }) {
  const [limit, setLimit] = useState(60)
  const list = cards.slice(0, limit)
  const more = cards.length > limit && <button onClick={() => setLimit(l => l + 60)} className="mx-auto mt-3 block text-[15px] text-[var(--mg-blue)]">Показать ещё {Math.min(60, cards.length - limit)}</button>
  if (variant === 'calm') {
    return (
      <div className="mx-4 mt-3 overflow-hidden rounded-[12px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)]">
        {list.map((c, i) => <CalmRow key={`${c.origin}${c.id}`} c={c} now={now} first={i === 0} showStage={showStage} onOpen={onOpen} press={press} />)}
        {more}
      </div>
    )
  }
  return (
    <div className="mt-3 flex flex-col gap-2.5 px-4">
      {list.map(c => <GlassCard key={`${c.origin}${c.id}`} c={c} now={now} showStage={showStage} ai={variant === 'ai'} onOpen={onOpen} press={press} />)}
      {more}
    </div>
  )
}

function CalmRow({ c, now, first, showStage, onOpen, press }: { c: Card; now: number; first: boolean; showStage: boolean; onOpen: (c: Card) => void; press: Press }) {
  const na = nextAction(c, now)
  const p = press(c)
  return (
    <button {...p} onClick={() => !p.wasLong() && onOpen(c)} className="relative block w-full select-none pl-4 text-left active:bg-[var(--mg-fill2)]">
      {!first && <span className="absolute left-4 right-0 top-0 h-px bg-[var(--mg-separator)]" />}
      <div className="flex items-center gap-2 py-2.5 pr-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-[16px] font-semibold tracking-[-.3px]">{c.name}</span>
            {c.price != null && <span className="shrink-0 text-[15px] tabular-nums text-[var(--mg-label)]">{rub(c.price)}</span>}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[14px]">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: na.tone === 'plain' ? 'var(--mg-label3)' : TONE[na.tone] }} />
            <span className="min-w-0 flex-1 truncate" style={{ color: TONE[na.tone] }}>{na.text}</span>
            {na.due && <span className="shrink-0 tabular-nums" style={{ color: na.tone === 'red' ? 'var(--mg-red)' : 'var(--mg-label2)' }}>{na.due}</span>}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 truncate text-[12px] text-[var(--mg-label3)]">
            <span className="truncate">{[c.responsible, c.source, showStage ? c.stageName : null].filter(Boolean).join(' · ')}</span>
            <Signals c={c} now={now} />
          </div>
        </div>
        <Chevron />
      </div>
    </button>
  )
}

function GlassCard({ c, now, showStage, ai, onOpen, press }: { c: Card; now: number; showStage: boolean; ai: boolean; onOpen: (c: Card) => void; press: Press }) {
  const na = nextAction(c, now)
  const p = press(c)
  const hot = na.tone === 'red' || na.tone === 'orange'
  return (
    <button {...p} onClick={() => !p.wasLong() && onOpen(c)}
      style={{ transition: `transform .25s ${EASE}` }}
      className="relative block w-full select-none overflow-hidden rounded-[18px] bg-[var(--mg-surface)] px-3.5 py-3 text-left shadow-[var(--mg-shadowCard)] active:scale-[.98]">
      {hot && <span className="absolute bottom-3 left-0 top-3 w-[3px] rounded-r-full" style={{ background: TONE[na.tone] }} />}
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1 text-[17px] font-semibold leading-[22px] tracking-[-.4px] [display:-webkit-box] [-webkit-line-clamp:2] [-webkit-box-orient:vertical] overflow-hidden">{c.name}</span>
        {c.price != null && <span className="shrink-0 text-[17px] font-semibold tabular-nums tracking-[-.4px]">{rub(c.price)}</span>}
      </div>
      <div className="mt-2 flex items-center gap-2 rounded-[12px] bg-[var(--mg-surface2)] px-2.5 py-2">
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full" style={{ background: na.tone === 'plain' ? 'var(--mg-fill2)' : `color-mix(in srgb, ${TONE[na.tone]} 16%, transparent)`, color: TONE[na.tone] }}>
          {na.tone === 'red' ? <IconAlert /> : na.tone === 'orange' ? <IconFlag /> : <IconCal />}
        </span>
        <span className="min-w-0 flex-1 truncate text-[15px] font-medium" style={{ color: na.tone === 'plain' ? 'var(--mg-label)' : TONE[na.tone] }}>{na.text}</span>
        {na.due && <span className="shrink-0 text-[13px] tabular-nums text-[var(--mg-label2)]">{na.due}</span>}
      </div>
      <div className="mt-2 flex items-center gap-1.5 text-[13px] text-[var(--mg-label2)]">
        <Avatar name={c.responsible} />
        <span className="truncate">{c.responsible ?? 'без ответственного'}</span>
        {c.source && <><span className="text-[var(--mg-label3)]">·</span><span className="truncate">{c.source}</span></>}
        <span className="ml-auto flex shrink-0 items-center gap-1">
          {showStage && <span className="max-w-[120px] truncate text-[12px] text-[var(--mg-label3)]">{c.stageName}</span>}
        </span>
      </div>
      {(ai || (!c.closed && isStuck(c.updatedAt, now))) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <Signals c={c} now={now} />
          {ai && c.price != null && c.price >= 150_000 && na.tone !== 'plain' && na.tone !== 'blue' && (
            <span className="inline-flex items-center gap-1 rounded-full px-1.5 py-px text-[11px] font-medium" style={{ background: 'color-mix(in srgb, var(--mg-ai1) 14%, transparent)', color: 'var(--mg-ai1)' }}><Spark s={10} /> крупная сделка без движения задач</span>
          )}
        </div>
      )}
    </button>
  )
}

function BoardView({ variant, stages, cards, now, onOpen, press, sort }: { variant: Variant; stages: BoardColumn[]; cards: Card[]; now: number; onOpen: (c: Card) => void; press: Press; sort: (a: Card, b: Card) => number }) {
  return (
    <div className="mg-scroll mt-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 [scroll-padding:16px]">
      {stages.map(s => {
        const list = cards.filter(c => c.stageId === s.id).sort(sort)
        if (list.length === 0) return null
        return (
          <section key={s.id} className="w-[86%] shrink-0 snap-start">
            <div className="mb-2 flex items-baseline gap-2 px-1">
              <h2 className="min-w-0 flex-1 truncate text-[17px] font-semibold">{s.name}</h2>
              <span className="text-[15px] tabular-nums text-[var(--mg-label3)]">{list.length}</span>
            </div>
            {variant === 'calm'
              ? <div className="overflow-hidden rounded-[12px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)]">{list.slice(0, 40).map((c, i) => <CalmRow key={`${c.origin}${c.id}`} c={c} now={now} first={i === 0} showStage={false} onOpen={onOpen} press={press} />)}</div>
              : <div className="flex flex-col gap-2">{list.slice(0, 40).map(c => <GlassCard key={`${c.origin}${c.id}`} c={c} now={now} showStage={false} ai={variant === 'ai'} onOpen={onOpen} press={press} />)}</div>}
            {list.length === 0 && <p className="rounded-[12px] border border-dashed border-[var(--mg-separator)] px-3 py-6 text-center text-[13px] text-[var(--mg-label3)]">Нет сделок</p>}
            {list.length > 40 && <p className="mt-2 text-center text-[13px] text-[var(--mg-label3)]">и ещё {list.length - 40}</p>}
          </section>
        )
      })}
    </div>
  )
}

// ——— Нижняя панель ———

function TabBar({ variant, onSearch, onAi }: { variant: Variant; onSearch: () => void; onAi: () => void }) {
  const tabs = [{ l: 'Воронка', i: <IconBoard s={22} />, on: true }, { l: 'Сегодня', i: <IconSun /> }, { l: 'Входящие', i: <IconInbox /> }]
  if (variant === 'calm') {
    return (
      <nav className="absolute inset-x-0 bottom-0 z-20 flex border-t border-[var(--mg-separator)] pb-[max(env(safe-area-inset-bottom),20px)] pt-1.5 backdrop-blur-xl [background:var(--mg-glass)]">
        {tabs.map(t => (
          <button key={t.l} className={`flex flex-1 flex-col items-center gap-0.5 text-[10px] font-medium ${t.on ? 'text-[var(--mg-label)]' : 'text-[var(--mg-label3)]'}`}>{t.i}{t.l}</button>
        ))}
        <button onClick={onSearch} className="flex flex-1 flex-col items-center gap-0.5 text-[10px] font-medium text-[var(--mg-label3)]"><IconSearch s={22} />Поиск</button>
      </nav>
    )
  }
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-end gap-2.5 px-4 pb-[max(env(safe-area-inset-bottom),22px)]">
      <nav className="pointer-events-auto flex h-[62px] flex-1 items-center rounded-full border border-[var(--mg-glassBorder)] px-1.5 shadow-[var(--mg-glassShadow)] backdrop-blur-2xl backdrop-saturate-150 [background:var(--mg-glass)]">
        {tabs.map(t => (
          <button key={t.l} className={`flex h-[52px] flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-[10px] font-medium ${t.on ? 'bg-[var(--mg-fill2)] text-[var(--mg-label)]' : 'text-[var(--mg-label2)]'}`}>{t.i}{t.l}</button>
        ))}
      </nav>
      {variant === 'ai'
        ? <button onClick={onAi} aria-label="Спросить ИИ" className="pointer-events-auto grid h-[62px] w-[62px] shrink-0 place-items-center rounded-full p-[1.5px] shadow-[var(--mg-glassShadow)]" style={{ background: 'conic-gradient(from 0deg,var(--mg-ai1),var(--mg-ai2),var(--mg-ai3),var(--mg-ai4),var(--mg-ai1))' }}>
            <span className="grid h-full w-full place-items-center rounded-full backdrop-blur-2xl [background:var(--mg-glass)]"><Spark s={22} /></span>
          </button>
        : <button onClick={onSearch} aria-label="Поиск" className="pointer-events-auto grid h-[62px] w-[62px] shrink-0 place-items-center rounded-full border border-[var(--mg-glassBorder)] shadow-[var(--mg-glassShadow)] backdrop-blur-2xl [background:var(--mg-glass)]"><IconSearch s={22} /></button>}
    </div>
  )
}

// ——— Листы и меню ———

function Sheet({ title, onClose, children, right }: { title: string; onClose: () => void; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-40">
      <div onClick={onClose} className="absolute inset-0 bg-[var(--mg-scrim)]" style={{ animation: 'mgFade .25s' }} />
      <div className="absolute inset-x-0 bottom-0 flex max-h-[88%] flex-col rounded-t-[28px] bg-[var(--mg-bg)] shadow-[var(--mg-shadowSheet)]" style={{ animation: `mgUp .42s ${EASE}` }}>
        <div className="mx-auto mt-1.5 h-[5px] w-9 rounded-full bg-[var(--mg-fill)]" />
        <div className="flex items-center px-4 pb-2 pt-2">
          <button onClick={onClose} aria-label="Закрыть" className="grid h-8 w-8 place-items-center rounded-full bg-[var(--mg-fill2)] text-[var(--mg-label2)]"><IconX /></button>
          <h2 className="flex-1 text-center text-[17px] font-semibold">{title}</h2>
          <span className="w-8">{right}</span>
        </div>
        <div className="mg-scroll overflow-y-auto px-4 pb-[max(env(safe-area-inset-bottom),24px)]">{children}</div>
      </div>
    </div>
  )
}

function Group({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <div className="mb-5">
      {title && <div className="mb-1.5 px-4 text-[13px] uppercase tracking-[-.08px] text-[var(--mg-label2)]">{title}</div>}
      <div className="overflow-hidden rounded-[12px] bg-[var(--mg-surface)] [&>*+*]:border-t [&>*+*]:border-[var(--mg-separator)]">{children}</div>
    </div>
  )
}

function Row({ children, right, onClick, href }: { children: React.ReactNode; right?: React.ReactNode; onClick?: () => void; href?: string }) {
  const cls = 'flex min-h-[44px] w-full items-center gap-2 px-4 py-2 text-left text-[17px] active:bg-[var(--mg-fill2)]'
  const inner = <><span className="flex min-w-0 flex-1 items-center gap-2">{children}</span>{right}</>
  if (href) return <a href={href} target="_blank" rel="noreferrer" className={cls}>{inner}</a>
  return onClick ? <button onClick={onClick} className={cls}>{inner}</button> : <div className={cls}>{inner}</div>
}

function DealSheet({ card: c, now, ai, onClose }: { card: Card; now: number; ai: boolean; onClose: () => void }) {
  const na = nextAction(c, now)
  const tel = c.phones[0] ? `tel:+7${c.phones[0].replace(/\D/g, '').slice(-10)}` : null
  const zoneName = c.zone ? ZONES.find(z => z.id === c.zone)?.label : 'вне зон'
  return (
    <Sheet title="Сделка" onClose={onClose}>
      <div className="px-1 pb-3">
        <div className="text-[13px] text-[var(--mg-label2)]">{c.stageName} · {zoneName}</div>
        <h3 className="mt-0.5 text-[22px] font-bold leading-[28px] tracking-[.35px]">{c.name}</h3>
        {c.price != null && <div className="mt-1 text-[28px] font-semibold tabular-nums tracking-[.3px]">{rub(c.price)}</div>}
      </div>
      <div className="mb-4 grid grid-cols-3 gap-2">
        <Action href={tel} label="Позвонить" icon={<IconPhone />} />
        <Action href={c.url} label={c.origin === 'amo' ? 'В amoCRM' : 'Карточка'} icon={<IconOpen />} external />
        <Action label="Задача" icon={<IconCal s={20} />} disabled hint="Ставится в amo" />
      </div>
      <div className="mb-5 rounded-[14px] px-3.5 py-3" style={{ background: na.tone === 'plain' ? 'var(--mg-surface)' : `color-mix(in srgb, ${TONE[na.tone]} 12%, var(--mg-surface))` }}>
        <div className="text-[13px] text-[var(--mg-label2)]">Следующий шаг</div>
        <div className="mt-0.5 text-[17px] font-semibold" style={{ color: na.tone === 'plain' ? 'var(--mg-label)' : TONE[na.tone] }}>{na.text}</div>
        {na.due && <div className="text-[15px] text-[var(--mg-label2)]">{na.due}</div>}
      </div>
      {ai && (
        <div className="mb-5 rounded-[16px] p-[1.5px]" style={{ background: 'linear-gradient(120deg,var(--mg-ai1),var(--mg-ai2),var(--mg-ai3))' }}>
          <div className="rounded-[15px] bg-[var(--mg-surface)] p-3">
            <div className="flex items-center gap-1.5 text-[15px] font-semibold"><Spark /> ИИ по этой сделке <span className="ml-auto rounded-full bg-[var(--mg-fill2)] px-2 py-px text-[11px] font-medium text-[var(--mg-label2)]">прототип</span></div>
            <div className="mt-2 grid gap-1.5">
              {['Разобрать переписку и риски', 'Предложить следующий шаг', 'Подготовить ответ клиенту'].map(t => (
                <button key={t} disabled className="flex h-10 items-center rounded-[10px] bg-[var(--mg-fill2)] px-3 text-left text-[15px] text-[var(--mg-label2)] opacity-70">{t}</button>
              ))}
            </div>
            <p className="mt-2 text-[12px] text-[var(--mg-label3)]">Кнопки не работают: агент продаж ещё не подключён.</p>
          </div>
        </div>
      )}
      <Group>
        <Row right={<span className="text-[var(--mg-label2)]">{c.responsible ?? '—'}</span>}>Ответственный</Row>
        <Row right={<span className="text-[var(--mg-label2)]">{c.contact ?? '—'}</span>}>Клиент</Row>
        {c.source && <Row right={<span className="text-[var(--mg-label2)]">{c.source}</span>}>Источник</Row>}
        {c.product && <Row right={<span className="max-w-[60%] truncate text-[var(--mg-label2)]">{c.product}</span>}>Изделие</Row>}
        {c.orderNo && <Row right={<span className="text-[var(--mg-label2)]">{c.orderNo}</span>}>№ заказа</Row>}
      </Group>
      <Group>
        <Row right={<span className="text-[var(--mg-label2)]">{fmtDue(c.createdAt, now)}</span>}>Создана</Row>
        <Row right={<span className="text-[var(--mg-label2)]">{fmtDue(c.updatedAt, now)}</span>}>Последнее изменение</Row>
      </Group>
      {c.tags.length > 0 && <div className="mb-4 flex flex-wrap gap-1.5">{c.tags.map(t => <span key={t} className="rounded-full bg-[var(--mg-fill2)] px-2.5 py-1 text-[13px] text-[var(--mg-label2)]">{t}</span>)}</div>}
    </Sheet>
  )
}

function Action({ href, label, icon, external, disabled, hint }: { href?: string | null; label: string; icon: React.ReactNode; external?: boolean; disabled?: boolean; hint?: string }) {
  const cls = 'flex h-[62px] flex-col items-center justify-center gap-1 rounded-[14px] bg-[var(--mg-surface)] text-[12px] font-medium'
  if (!href || disabled) return <span title={hint} className={`${cls} text-[var(--mg-label3)]`}>{icon}{label}</span>
  return <a href={href} target={external ? '_blank' : undefined} rel="noreferrer" className={`${cls} text-[var(--mg-blue)] active:opacity-60`}>{icon}{label}</a>
}

function ContextMenu({ card: c, y, now, onClose, onOpen }: { card: Card; y: number; now: number; onClose: () => void; onOpen: () => void }) {
  const tel = c.phones[0] ? `tel:+7${c.phones[0].replace(/\D/g, '').slice(-10)}` : null
  const na = nextAction(c, now)
  const item = 'flex h-11 w-full items-center justify-between px-4 text-[17px] active:bg-[var(--mg-fill2)]'
  return (
    <div className="absolute inset-0 z-30" onClick={onClose}>
      <div className="absolute inset-0 bg-[var(--mg-scrim)] backdrop-blur-[6px]" style={{ animation: 'mgFade .2s' }} />
      <div className="absolute left-4 right-4" style={{ top: Math.max(60, y - 40), animation: `mgPop .28s ${EASE}` }} onClick={e => e.stopPropagation()}>
        <div className="mb-2 rounded-[16px] bg-[var(--mg-surface)] px-3.5 py-3 shadow-[var(--mg-glassShadow)]">
          <div className="truncate text-[17px] font-semibold">{c.name}</div>
          <div className="truncate text-[14px]" style={{ color: TONE[na.tone] }}>{na.text}{na.due ? ` · ${na.due}` : ''}</div>
        </div>
        <div className="w-[250px] overflow-hidden rounded-[14px] border border-[var(--mg-glassBorder)] shadow-[var(--mg-glassShadow)] backdrop-blur-2xl [background:var(--mg-glass)] [&>*+*]:border-t [&>*+*]:border-[var(--mg-separator)]">
          <button onClick={onOpen} className={item}>Открыть <IconOpen /></button>
          {tel ? <a href={tel} className={item}>Позвонить <IconPhone /></a> : <span className={`${item} text-[var(--mg-label3)]`}>Нет телефона <IconPhone /></span>}
          <a href={c.url} target="_blank" rel="noreferrer" className={item}>{c.origin === 'amo' ? 'Открыть в amoCRM' : 'Карточка сделки'} <IconOpen /></a>
          <button onClick={() => { navigator.clipboard?.writeText(c.name); onClose() }} className={item}>Скопировать название <IconCopy /></button>
        </div>
      </div>
    </div>
  )
}

function AiSheet({ onClose }: { onClose: () => void }) {
  const heads = [
    { n: 'ИИ — руководитель продаж', d: 'воронка, скорость ответа, зависшие сделки, подсказки менеджерам' },
    { n: 'ИИ — финансовый директор', d: 'деньги, маржа, отклонения от плана (только в разделе CFO)' },
    { n: 'ИИ — руководитель производства', d: 'загрузка цеха, сроки, брак' },
    { n: 'ИИ — руководитель реализации', d: 'монтажи, отгрузки, рекламации' },
  ]
  return (
    <Sheet title="Спросить ИИ" onClose={onClose}>
      <div className="mb-4 rounded-[16px] p-[1.5px]" style={{ background: 'linear-gradient(120deg,var(--mg-ai1),var(--mg-ai2),var(--mg-ai3),var(--mg-ai4))' }}>
        <div className="flex items-center gap-2 rounded-[15px] bg-[var(--mg-surface)] px-3 py-2.5">
          <Spark />
          <input disabled placeholder="Например: какие сделки потеряем на этой неделе?" className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-[var(--mg-label3)]" />
        </div>
      </div>
      <p className="mb-4 rounded-[12px] bg-[var(--mg-fill2)] px-3 py-2 text-[14px] text-[var(--mg-label2)]">Прототип: агенты ещё не подключены, поле не отправляет вопрос. Здесь будет общий вход к ИИ из любого раздела.</p>
      <Group title="ИИ-руководители">
        {heads.map(h => (
          <Row key={h.n} right={<span className="rounded-full bg-[var(--mg-fill2)] px-2 py-px text-[12px] text-[var(--mg-label2)]">не подключён</span>}>
            <span className="min-w-0"><span className="block truncate text-[16px]">{h.n}</span><span className="block truncate text-[13px] text-[var(--mg-label2)]">{h.d}</span></span>
          </Row>
        ))}
      </Group>
      <Group title="Что будет в этом окне">
        <Row>Задачи агентов и их статус</Row>
        <Row>Решения на согласование</Row>
        <Row>История действий и полномочия</Row>
      </Group>
    </Sheet>
  )
}

function Skeleton({ glass }: { glass: boolean }) {
  return (
    <div className="px-4" aria-label="Загружаю воронку" role="status">
      <div className={`grid gap-2.5 ${glass ? 'grid-cols-2' : 'grid-cols-4'}`}>{Array.from({ length: 4 }).map((_, i) => <div key={i} className={`${glass ? 'h-[76px] rounded-[18px]' : 'h-[52px] rounded-[10px]'} animate-pulse bg-[var(--mg-fill2)]`} />)}</div>
      {Array.from({ length: 6 }).map((_, i) => <div key={i} className="mt-2.5 h-[96px] animate-pulse rounded-[18px] bg-[var(--mg-surface)]" />)}
    </div>
  )
}

// ——— Мелочи ———

function Segmented<T extends string>({ value, onChange, items, glass }: { value: T; onChange: (v: T) => void; items: [T, React.ReactNode][]; glass: boolean }) {
  return (
    <span className={`inline-flex rounded-full p-[2px] ${glass ? 'border border-[var(--mg-glassBorder)] backdrop-blur-xl [background:var(--mg-glass)] shadow-[var(--mg-shadowCard)]' : 'bg-[var(--mg-fill2)]'}`}>
      {items.map(([k, icon]) => (
        <button key={k} onClick={() => onChange(k)} aria-pressed={value === k} aria-label={k === 'list' ? 'Список' : 'Канбан'}
          className={`grid h-7 w-9 place-items-center rounded-full ${value === k ? 'bg-[var(--mg-surface)] text-[var(--mg-label)] shadow-[0_1px_4px_rgba(0,0,0,.12)]' : 'text-[var(--mg-label2)]'}`}>{icon}</button>
      ))}
    </span>
  )
}

function RoundBtn({ children, onClick, label, glass, dot }: { children: React.ReactNode; onClick: () => void; label: string; glass: boolean; dot?: boolean }) {
  return (
    <button onClick={onClick} aria-label={label} className={`relative grid h-8 w-8 place-items-center rounded-full ${glass ? 'border border-[var(--mg-glassBorder)] backdrop-blur-xl [background:var(--mg-glass)] shadow-[var(--mg-shadowCard)]' : 'bg-[var(--mg-fill2)]'}`}>
      {children}{dot && <span className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-[var(--mg-blue)]" />}
    </button>
  )
}

function Avatar({ name }: { name: string | null }) {
  return <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[var(--mg-fill)] text-[9px] font-semibold text-[var(--mg-label2)]">{initials(name)}</span>
}
function Switch({ on }: { on: boolean }) {
  return <span className={`relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors ${on ? 'bg-[var(--mg-green)]' : 'bg-[var(--mg-fill)]'}`}><span className="absolute top-[2px] h-[27px] w-[27px] rounded-full bg-white shadow-[0_3px_8px_rgba(0,0,0,.15)]" style={{ left: on ? 22 : 2, transition: `left .25s ${EASE}` }} /></span>
}
const Check = () => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="var(--mg-blue)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8.5l3.2 3L13 4.5" /></svg>
const Chevron = () => <svg width="8" height="13" viewBox="0 0 8 13" fill="none" stroke="var(--mg-label3)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1.5 1.5l5 5-5 5" /></svg>

type IP = { s?: number }
const I = ({ s = 16, children }: IP & { children: React.ReactNode }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
function IconList({ s }: IP) { return <I s={s}><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" /></I> }
function IconBoard({ s }: IP) { return <I s={s}><rect x="3" y="4" width="5" height="16" rx="1.5" /><rect x="10" y="4" width="5" height="11" rx="1.5" /><rect x="17" y="4" width="4" height="7" rx="1.5" /></I> }
function IconFilter({ s }: IP) { return <I s={s}><path d="M4 6h16M7 12h10M10 18h4" /></I> }
function IconSearch({ s }: IP) { return <I s={s}><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></I> }
function IconSun({ s = 22 }: IP) { return <I s={s}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></I> }
function IconInbox({ s = 22 }: IP) { return <I s={s}><path d="M22 12h-6l-2 3h-4l-2-3H2" /><path d="M5.5 5h13L22 12v6a2 2 0 01-2 2H4a2 2 0 01-2-2v-6z" /></I> }
function IconAlert({ s = 14 }: IP) { return <I s={s}><path d="M12 8v5M12 16.5h.01" /><circle cx="12" cy="12" r="9" /></I> }
function IconCal({ s = 14 }: IP) { return <I s={s}><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></I> }
function IconFlag({ s = 14 }: IP) { return <I s={s}><path d="M5 21V4M5 4h11l-2 4 2 4H5" /></I> }
function IconPause({ s = 14 }: IP) { return <I s={s}><circle cx="12" cy="12" r="9" /><path d="M10 9v6M14 9v6" /></I> }
function IconPhone({ s = 20 }: IP) { return <I s={s}><path d="M5 3h3l2 5-2.5 1.5a11 11 0 006 6L15 13l5 2v3a2 2 0 01-2 2A16 16 0 013 5a2 2 0 012-2z" /></I> }
function IconOpen({ s = 18 }: IP) { return <I s={s}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" /></I> }
function IconCopy({ s = 18 }: IP) { return <I s={s}><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3" /></I> }
function IconX({ s = 14 }: IP) { return <I s={s}><path d="M6 6l12 12M18 6L6 18" /></I> }
function Spark({ s = 15 }: IP) {
  return <svg width={s} height={s} viewBox="0 0 24 24"><defs><linearGradient id="mgsp" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="var(--mg-ai1)" /><stop offset=".5" stopColor="var(--mg-ai2)" /><stop offset="1" stopColor="var(--mg-ai3)" /></linearGradient></defs><path fill="url(#mgsp)" d="M12 2l2.2 6.6L21 11l-6.8 2.3L12 20l-2.2-6.7L3 11l6.8-2.4z" /></svg>
}
