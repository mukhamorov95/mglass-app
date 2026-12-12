'use client'

import { OriginFilter, type Origin } from '../OriginFilter'
import { useCrmRefresh } from '@/lib/crm/useCrmRefresh'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { columnTotal, matchCard, openTaskCounts, periodRange, PERIODS, type BoardCard, type BoardColumn, type BoardFilter, type PeriodKey } from '@/lib/crm/pipelineBoard'
import { initialDealStage, PRODUCTS, SOURCE_TAGS, WON_STAGE } from '@/lib/crm/appDeals'
import { defaultNextStep, NextStepPicker } from '@/app/crm/NextStepPicker'
import { LOSS_REASONS } from '@/lib/crm/lossReasons'
import { workMinutesBetween, timerLevel } from '@/lib/crm/responseTimer'
import { waitLabel } from '@/lib/crm/waitLabel'
import { STUCK_DAYS } from '@/lib/crm/stuckDeals'
import { Bar, LoadFail } from '@/app/crm/CrmUi'
import { loadJson, sendOrToast, toast } from '@/lib/toast'

// Клиент из «Входящих» по телефону карточки: куда открыть и что с ним сейчас.
type Signal = { c: number; n: string | null; s: 'missed' | 'waiting' | 'ball' | null; since: string | null; repeat: boolean; at: string }

type Board = {
  columns: BoardColumn[]; people: string[]; stages: string[]; staff: { id: string; name: string }[]
  lossReasons: string[]; fetchedAt: string; closedDays: number; canPullAmo?: boolean
  me?: { uuid: string | null; amoId: number | null }
  seeAll?: boolean
}

const rub = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`
const dt = (iso: string) => new Date(iso).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Moscow' })
const tm = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' })

const AVA = ['#5b7db1', '#8a6bb0', '#3f8f7a', '#b0704a', '#7a8a3f', '#b04a6b', '#4a8ab0', 'var(--mg-label2)']
const TAG_TONES = [
  'bg-[#eef3fb] text-[#2d5a9a]', 'bg-[#f3eefb] text-[#6a3f9a]', 'bg-[#eaf6f0] text-[#2f7a55]',
  'bg-[#fbf1e8] text-[#9a5a2d]', 'bg-[#fbeef2] text-[#9a2d55]', 'bg-[var(--mg-fill2)] text-[var(--mg-label2)]',
]
function hash(s: string) { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h) }

// Цвета и названия зон — как на утверждённом макете.
const ZONE_COLOR: Record<number, string> = { 1: '#7aa7c7', 2: '#d9a441', 3: '#6aa77d' }
const ZONE_NAME: Record<number, string> = { 1: 'Квалификация', 2: 'Продажа', 3: 'Производство' }
function plural(n: number) { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? 'сделка' : a >= 2 && a <= 4 && (b < 10 || b >= 20) ? 'сделки' : 'сделок' }
// Теги источника — обводкой, как в amo; незнакомый тег — нейтральный.
const TAG_OUTLINE: [RegExp, string][] = [
  [/партн[её]р/i, 'text-[#3d7a52] border-[#a9d2b6] bg-[#eef7f1]'],
  [/дизайн/i, 'text-[#3d7a52] border-[#a9d2b6] bg-[#eef7f1]'],
  [/envy|энви/i, 'text-[#b4475e] border-[#efb7c3] bg-[#fdf0f3]'],
  [/сайт|авито|avito/i, 'text-[#2f6a9a] border-[#a9c8e2] bg-[#eef5fb]'],
  [/звон/i, 'text-[#7a5a12] border-[#e3cd94] bg-[#fcf6e6]'],
  [/повтор/i, 'text-[#3f6f86] border-[#a9cbdb] bg-[#eef6f9]'],
  [/рекоменд/i, 'text-[#5a46a8] border-[#c9bfec] bg-[#f4f1fc]'],
]
// Теги, которые ставит интеграция (линия Wazzup, чат), — канал, а не источник: на карточке не показываем, в фильтре остаются.
const TECH_TAG = /^(wz\b|wz\s*\(|chat$)/i
// В amo контакт звонка часто называется «Пропущенный 7929… (7495… - …)» — это не имя.
const CALL_NAME = /^(пропущенн|входящ|исходящ|звонок|\+?\d[\d\s()-]{6,}$)/i
const fmtPhone = (d?: string) => (d && d.length === 10 ? `+7 ${d.slice(0, 3)} ${d.slice(3, 6)}-${d.slice(6, 8)}-${d.slice(8)}` : null)
const tagCls = (t: string) => TAG_OUTLINE.find(([re]) => re.test(t))?.[1] ?? 'text-[var(--mg-label2)] border-[var(--mg-separator)] bg-[var(--mg-surface2)]'

type Preset = { key: string; label: string; short?: string; f: BoardFilter; dot?: string }
type Prefill = { contactId: number; client_name: string; phone: string; tags: string[] }

// Канал первого обращения → тег источника сделки.
const CHANNEL_SOURCE: Record<string, string> = { phone: 'Входящий звонок', avito: 'Авито', site: 'Сайт' }

// Порядок и названия — как в фильтре amo, к которому привыкли менеджеры.
const TASK_LABEL = { any: 'Задачи: все', none: 'Без задач', late: 'Просроченные задачи', today: 'Задачи на сегодня' } as const
const TASK_SHORT = { any: 'Все', none: 'Без задач', late: 'Просрочено', today: 'Сегодня' } as const
const QUICK_TASKS = [
  { key: 'late', label: 'Просрочено', tone: 'bg-[var(--mg-redBg)] text-[var(--mg-red)]' },
  { key: 'none', label: 'Без задач', tone: 'bg-[var(--mg-orangeBg)] text-[var(--mg-orange)]' },
  { key: 'today', label: 'На сегодня', tone: 'bg-[var(--mg-blueBg)] text-[var(--mg-blue)]' },
] as const

const WHO_KEY = 'crm-pipeline-who'
const PRESETS: Preset[] = [
  { key: 'all', label: 'Все сделки', f: {} },
  { key: 'mine', label: 'Только мои сделки', short: 'Мои', f: {} },
  { key: 'won', label: 'Успешно завершённые', short: 'Успешные', f: { status: 'won' } },
  { key: 'lost', label: 'Нереализованные сделки', short: 'Нереализ.', f: { status: 'lost' } },
  { key: 'notask', label: 'Без задач', f: { task: 'none' }, dot: '#e8a33d' },
  { key: 'late', label: 'Просроченные задачи', short: 'Просрочено', f: { task: 'late' }, dot: '#d9473a' },
  { key: 'today', label: 'Задачи на сегодня', short: 'Сегодня', f: { task: 'today' } },
  { key: 'nobudget', label: 'Без бюджета', f: { noBudget: true } },
  { key: 'stuck', label: `Без движения ${STUCK_DAYS}+ дн`, short: `${STUCK_DAYS}+ дн`, f: { stuckDays: STUCK_DAYS } },
  { key: 'week', label: 'Созданы за 7 дней', short: '7 дней', f: { createdDays: 7 } },
]

export default function PipelineClient() {
  const [board, setBoard] = useState<Board | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [q, setQ] = useState('')
  // Переход из «Сегодня» (панель РОПа): ?preset=, ?task=none|late|today, ?resp=<имя сотрудника или id amo>.
  // В адресе только сотрудник, не клиент. id amo переводим в имя, когда пришли карточки.
  const urlParams = useSearchParams()
  const [preset, setPreset] = useState(() => {
    const pr = urlParams.get('preset')
    return pr && PRESETS.some(p => p.key === pr) ? pr : 'all'
  })
  // Выбор «Мои / Все» помнит браузер; ?preset= в адресе главнее.
  const pickWho = (k: 'all' | 'mine') => {
    setPreset(k)
    try { localStorage.setItem(WHO_KEY, k) } catch {}
  }
  useEffect(() => {
    if (urlParams.get('preset')) return
    let saved: string | null = null
    try { saved = localStorage.getItem(WHO_KEY) } catch {}
    if (saved === 'mine') Promise.resolve().then(() => setPreset(p => p === 'all' ? 'mine' : p))
  }, [urlParams])
  const [extra, setExtra] = useState<BoardFilter>(() => {
    const task = urlParams.get('task'), resp = urlParams.get('resp')
    const f: BoardFilter = {}
    if (task === 'none' || task === 'late' || task === 'today') f.task = task
    if (resp && !/^\d+$/.test(resp)) f.responsibles = [resp]
    return f
  })
  const respId = useRef(/^\d+$/.test(urlParams.get('resp') ?? '') ? Number(urlParams.get('resp')) : null)
  const [period, setPeriod] = useState<PeriodKey | ''>('')
  const [tagQ, setTagQ] = useState('')
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const boxRef = useRef<HTMLDivElement>(null)
  const [creating, setCreating] = useState(false)
  const [prefill, setPrefill] = useState<Prefill | null>(null)
  const [moveErr, setMoveErr] = useState<string | null>(null)
  const [signals, setSignals] = useState<Record<string, Signal>>({})
  const boardRef = useRef<HTMLDivElement>(null)
  const revealTaskMatches = useRef(false)
  useEffect(() => {
    const load = () => fetch('/api/crm/inbox/signals', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null))
      .then(j => { if (j?.byPhone) setSignals(j.byPhone) }).catch(() => {})
    load()
    const t = setInterval(load, 60_000)
    return () => clearInterval(t)
  }, [])
  // На телефоне колонка во всю ширину: открываемся на первой непустой, а не на «Пусто».
  const scrolled = useRef(false)
  useEffect(() => {
    if (!board || scrolled.current || !boardRef.current) return
    scrolled.current = true
    if (window.innerWidth >= 768) return
    const first = boardRef.current.querySelector<HTMLElement>('section:not([data-empty])')
    if (first) boardRef.current.scrollLeft = first.offsetLeft - 8
  }, [board])
  const params = useSearchParams()
  const router = useRouter()
  const fromInbox = Number(params.get('new')) || null
  // 10.3 «В сделку» из «Входящих»: клиент, телефон и канал уже известны — подставляем.
  useEffect(() => {
    if (!fromInbox) return
    fetch(`/api/crm/inbox/${fromInbox}`, { cache: 'no-store' })
      .then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? `Ошибка ${r.status}`); return j })
      .then((j: { contact: { name: string | null }; channels: { kind: string; value: string }[]; items: { channel: string | null }[] }) => {
        const ph = j.channels.find(c => c.kind === 'phone') ?? j.channels.find(c => c.kind === 'whatsapp')
        const first = j.items.find(i => i.channel)?.channel ?? null
        const src = first ? CHANNEL_SOURCE[first] : undefined
        setPrefill({ contactId: fromInbox, client_name: j.contact.name ?? '', phone: ph ? `+7${ph.value}` : '', tags: src ? [src] : [] })
        setCreating(true)
      }, e => setMoveErr(`Клиент из «Входящих» не загрузился: ${(e as Error).message}`))
  }, [fromInbox])
  const [drag, setDrag] = useState<BoardCard | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const [losing, setLosing] = useState<BoardCard | null>(null)

  // Состояние меняется только в колбэке ответа, не в теле эффекта.
  const [origin, setOrigin] = useState<Origin>('all')
  const request = useRef(0)
  const moving = useRef(new Set<number>())
  const load = useCallback((fresh = false) => {
    if (moving.current.size) return Promise.resolve()
    const seq = ++request.current
    return loadJson<Board>(`/api/crm/pipeline${fresh ? '?fresh=1' : ''}`, { cache: 'no-store' })
      .then(r => {
        if (seq !== request.current) return
        if (r.error !== null) { setErr(r.error); return }
        setBoard(r.data); setErr(null); setNow(Date.now())
        const id = respId.current
        if (id != null) {
          respId.current = null
          const name = r.data.columns.flatMap(c => c.cards).find(c => c.responsibleId === id)?.responsible
          if (name) setExtra(e => ({ ...e, responsibles: [name] }))
        }
      })
      .finally(() => { if (seq === request.current) setLoading(false) })
  }, [])
  useCrmRefresh(load, loading || !!drag || !!losing, 90_000)
  useEffect(() => { load() }, [load])
  const refresh = () => { if (moving.current.size) return; setLoading(true); load(true) }

  // Перенос сделки приложения в другую колонку: сразу на экране, при ошибке — обратно.
  const place = (card: BoardCard, toId: number, patch: Partial<BoardCard> = {}) =>
    setBoard(b => b && ({
      ...b,
      columns: b.columns.map(c => ({
        ...c,
        cards: c.id === toId
          ? [{ ...card, ...patch, stageId: toId }, ...c.cards.filter(x => !(x.origin === card.origin && x.id === card.id))]
          : c.cards.filter(x => !(x.origin === card.origin && x.id === card.id)),
      })),
    }))
  const archive = async (card: BoardCard) => {
    if (card.origin !== 'app') return
    const saved = await sendOrToast('Не удалось перенести сделку в архив', `/api/deals/${card.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archived: true }),
    })
    if (saved) await load()
  }
  const move = async (card: BoardCard, col: BoardColumn, reason?: string) => {
    if (card.origin !== 'app' || card.stageId === col.id) return
    if (col.kind === 'lost' && !reason) { setLosing({ ...card, stageId: col.id }); return }
    if (moving.current.has(card.id) || loading) return
    moving.current.add(card.id)
    request.current++
    const fromId = card.stageId
    const nowIso = new Date().toISOString()
    place(card, col.id, col.kind === 'open' ? { closedAt: null, lossReason: null } : { closedAt: nowIso, lossReason: reason ?? null })
    setMoveErr(null)
    const body = col.kind === 'lost' ? { lost: true, reason } : { stage: col.kind === 'won' ? WON_STAGE : col.name }
    try {
      const r = await fetch(`/api/crm/deals/${card.id}/stage`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const j = await r.json()
      if (!r.ok || !j?.ok) {
        place(card, fromId)
        setMoveErr(r.status < 500 && j?.error ? j.error : 'Не удалось подтвердить смену этапа.')
      } else if (j.warning) setMoveErr('Этап изменён, но запись в истории не подтверждена.')
    } catch {
      place(card, fromId)
      setMoveErr('Связь прервалась. Проверьте этап после обновления воронки.')
    } finally {
      moving.current.delete(card.id)
      await load()
    }
  }

  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (open && boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown); document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  const all = useMemo(() => board?.columns.flatMap(c => c.cards) ?? [], [board])
  const options = useMemo(() => {
    const counted = (xs: (string | null | undefined)[]) => {
      const m = new Map<string, number>()
      for (const x of xs) if (x) m.set(x, (m.get(x) ?? 0) + 1)
      return [...m.entries()].sort((a, b) => b[1] - a[1])
    }
    const count = (xs: (string | null | undefined)[]) => counted(xs).map(([v]) => v)
    return {
      tagCounts: counted(all.flatMap(c => c.tags)),
      creators: count(all.map(c => c.createdBy)),
      tags: count(all.flatMap(c => c.tags)),
      sources: count(all.map(c => c.source)),
      products: count(all.flatMap(c => (c.product ? c.product.split(', ') : []))),
    }
  }, [all])

  const filter: BoardFilter = useMemo(() => ({
    ...PRESETS.find(p => p.key === preset)?.f,
    ...(preset === 'mine' ? { mine: board?.me ?? { uuid: null, amoId: null } } : {}),
    ...extra, origin,
    created: period ? periodRange(period, now) : null,
    q,
  }), [preset, extra, q, period, board, now, origin])
  // «Успешные» и «Нереализованные» — как в amo: только закрытые, без колонок открытых этапов.
  // Счётчики в фильтре, как в amo: сколько сделок даст набор и сколько у каждого ответственного
  // при остальных условиях — так РОП видит «без задач» и «просрочено» по каждому менеджеру.
  const presetCounts = useMemo(() => new Map(PRESETS.map(p => [p.key, all.filter(c => matchCard(c, {
    ...p.f, origin, ...(p.key === 'mine' ? { mine: board?.me ?? { uuid: null, amoId: null } } : {}),
  }, now)).length])), [all, board, now, origin])
  const respCounts = useMemo(() => {
    const m = new Map<string, number>((board?.people ?? []).map(p => [p, 0]))
    for (const c of all) if (c.responsible && matchCard(c, { ...filter, responsibles: [] }, now)) m.set(c.responsible, (m.get(c.responsible) ?? 0) + 1)
    return m
  }, [all, board, filter, now])
  const taskFocus = filter.task && filter.task !== 'any' ? filter.task : null
  const taskCounts = useMemo(() => openTaskCounts(board?.columns ?? [], filter, now), [board, filter, now])
  const columns = useMemo(() => (board?.columns ?? [])
    .filter(c => (!filter.status || c.kind === filter.status) && (!taskFocus || c.kind === 'open'))
    .map(c => ({ ...c, cards: c.cards.filter(x => matchCard(x, filter, now)) })), [board, filter, now, taskFocus])
  const openCols = columns.filter(c => c.kind === 'open')
  const shownOpen = openCols.reduce((s, c) => s + c.cards.length, 0)
  useEffect(() => {
    if (!revealTaskMatches.current) return
    revealTaskMatches.current = false
    const viewport = boardRef.current
    const first = viewport?.querySelector<HTMLElement>('section:not([data-empty])')
    if (!viewport || !first) return
    const offset = first.getBoundingClientRect().left - viewport.getBoundingClientRect().left
    viewport.scrollLeft += offset - parseFloat(getComputedStyle(viewport).paddingLeft)
  }, [columns])
  const pr = preset !== 'all' ? PRESETS.find(p => p.key === preset) : null
  const chips = ([
    pr && !pr.f.task ? [pr.label, pr.short ?? pr.label] : null,
    period ? [PERIODS.find(p => p.key === period)?.label ?? '', PERIODS.find(p => p.key === period)?.label ?? ''] : null,
    extra.responsibles?.length ? [`Ответственный: ${extra.responsibles.join(', ')}`, extra.responsibles.join(', ')] : null,
    extra.createdBy?.length ? [`Создал: ${extra.createdBy.join(', ')}`, `Создал: ${extra.createdBy.join(', ')}`] : null,
    extra.stageIds?.length ? [`Этап: ${extra.stageIds.length}`, `Этап: ${extra.stageIds.length}`] : null,
    extra.tags?.length ? [`Теги: ${extra.tags.join(', ')}`, extra.tags.join(', ')] : null,
    extra.sources?.length ? [`Источник: ${extra.sources.join(', ')}`, extra.sources.join(', ')] : null,
    extra.products?.length ? [`Изделие: ${extra.products.join(', ')}`, extra.products.join(', ')] : null,
    taskFocus ? [TASK_LABEL[taskFocus], TASK_SHORT[taskFocus]] : null,
    extra.priceFrom != null || extra.priceTo != null ? [`Бюджет ${extra.priceFrom ?? 0}–${extra.priceTo ?? '∞'}`, `${extra.priceFrom ?? 0}–${extra.priceTo ?? '∞'} ₽`] : null,
  ].filter(Boolean) as [string, string][])
  const reset = () => { setOrigin('all'); setPreset('all'); setExtra({}); setQ(''); setPeriod(''); setTagQ('') }
  const toggle = (k: 'tags' | 'sources' | 'products', v: string) =>
    setExtra(e => { const cur: string[] = e[k] ?? []; return { ...e, [k]: cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v] } })

  return (
    <div className="flex h-full flex-col bg-[var(--mg-fill2)] text-[var(--mg-label)]">
      {drag?.origin === 'app' && (
        <div className="fixed right-4 top-4 z-50 rounded-xl border-2 border-dashed border-[var(--mg-orange)] bg-[var(--mg-surface)] px-6 py-4 font-semibold shadow-lg"
          onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }}
          onDrop={e => { e.preventDefault(); setOver(null); setDrag(null); void archive(drag) }}>
          🗑 В архив
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2.5 border-b border-[var(--mg-separator)] bg-[var(--mg-surface)] px-3 py-2.5 md:px-4">
        <div ref={boxRef} className="relative min-w-0 max-w-[520px] flex-1">
          <div className="flex h-8 cursor-text items-center gap-2 overflow-hidden rounded-[8px] border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-2.5" onClick={() => setOpen(true)}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="var(--mg-label3)" strokeWidth="1.6" className="flex-none"><circle cx="7" cy="7" r="5" /><path d="M11 11l3.5 3.5" /></svg>
            {chips.map(([full, short]) => <span key={full} title={full} className="min-w-0 shrink truncate whitespace-nowrap rounded bg-[var(--mg-fill2)] px-1.5 text-[12px]"><span className="md:hidden">{short}</span><span className="max-md:hidden">{full}</span></span>)}
            <input value={q} onChange={e => setQ(e.target.value)} onFocus={() => setOpen(true)}
              placeholder={chips.length ? '' : 'Поиск и фильтр'}
              className="w-0 min-w-[16px] flex-1 md:min-w-[40px] bg-transparent text-[13px] outline-none placeholder:text-[var(--mg-label3)]" />
            {(chips.length > 0 || q || origin !== 'all') && <button onClick={e => { e.stopPropagation(); reset() }} className="flex-none text-[12px] text-[var(--mg-label3)] hover:text-[var(--mg-label)]">сбросить</button>}
          </div>
          {open && board && (
            <div className="crm-in absolute left-0 top-10 z-40 flex max-h-[calc(100vh-130px)] w-[1040px] max-w-[96vw] flex-col rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] shadow-[0_12px_32px_rgba(0,0,0,.12)]">
              <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[210px_1fr_280px] md:overflow-hidden">
                <div className="border-b border-[var(--mg-separator)] p-2 md:overflow-y-auto md:border-b-0 md:border-r">
                  {PRESETS.map(p => (
                    <button key={p.key} onClick={() => {
                      setPreset(p.key)
                      if (p.f.task || p.f.status) setExtra(x => ({ ...x, task: undefined }))
                    }}
                      className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] ${preset === p.key ? 'bg-[var(--mg-fill2)] font-semibold' : 'hover:bg-[var(--mg-fill2)]'}`}>
                      {p.dot && <i className="h-2 w-2 flex-none rounded-full" style={{ background: p.dot }} />}
                      <span className="flex-1">{p.label}</span>
                      <span className="tabular-nums text-[11.5px] font-normal text-[var(--mg-label3)]">{presetCounts.get(p.key) ?? ''}</span>
                    </button>
                  ))}
                </div>
                <div className="grid auto-rows-min content-start grid-cols-[110px_1fr] items-start gap-x-2.5 gap-y-2.5 p-3 text-[12.5px] md:overflow-y-auto">
                  <span className="pt-1 text-[var(--mg-label3)]">Ответственный</span>
                  <Chips values={board.people} counts={respCounts} on={extra.responsibles ?? []}
                    onToggle={v => setExtra(x => { const cur = x.responsibles ?? []; return { ...x, responsibles: cur.includes(v) ? cur.filter(y => y !== v) : [...cur, v] } })} />
                  <span className="pt-1 text-[var(--mg-label3)]">Задачи</span>
                  <select aria-label="Задачи" value={filter.task ?? 'any'} onChange={e => setExtra(x => ({ ...x, task: e.target.value as BoardFilter['task'] }))} className="h-7 rounded border border-[var(--mg-separator)] px-1.5">
                    {(['any', 'none', 'late', 'today'] as const).map(k => <option key={k} value={k}>{TASK_LABEL[k]}</option>)}
                  </select>
                  <span className="pt-1 text-[var(--mg-label3)]">Создана</span>
                  <select value={period} onChange={e => setPeriod(e.target.value as PeriodKey | '')} className="h-7 rounded border border-[var(--mg-separator)] px-1.5">
                    <option value="">За всё время</option>
                    {PERIODS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
                  </select>
                  <span className="pt-1 text-[var(--mg-label3)]">Этап</span>
                  <div className="flex flex-wrap gap-1">
                    {board.columns.map(c => {
                      const on = (extra.stageIds ?? []).includes(c.id)
                      return (
                        <button key={c.id} onClick={() => setExtra(x => { const cur = x.stageIds ?? []; return { ...x, stageIds: on ? cur.filter(y => y !== c.id) : [...cur, c.id] } })}
                          className={`rounded border px-1.5 text-[11.5px] leading-5 ${on ? 'border-[var(--mg-label)] bg-[var(--mg-tint)] text-[var(--mg-onTint)]' : 'border-[var(--mg-separator)] text-[var(--mg-label2)] hover:border-[var(--mg-label3)]'}`}>{c.name}</button>
                      )
                    })}
                  </div>
                  <span className="pt-1 text-[var(--mg-label3)]">Кем создана</span>
                  <Chips values={options.creators} on={extra.createdBy ?? []}
                    onToggle={v => setExtra(x => { const cur = x.createdBy ?? []; return { ...x, createdBy: cur.includes(v) ? cur.filter(y => y !== v) : [...cur, v] } })} />
                  <span className="pt-1 text-[var(--mg-label3)]">Источник</span>
                  <Chips values={options.sources} on={extra.sources ?? []} onToggle={v => toggle('sources', v)} />
                  <span className="pt-1 text-[var(--mg-label3)]">Изделие</span>
                  <Chips values={options.products} on={extra.products ?? []} onToggle={v => toggle('products', v)} />
                  <span className="pt-1 text-[var(--mg-label3)]">Бюджет, ₽</span>
                  <div className="flex gap-2">
                    <input inputMode="numeric" placeholder="от" value={extra.priceFrom ?? ''} onChange={e => setExtra(x => ({ ...x, priceFrom: e.target.value ? Number(e.target.value.replace(/\D/g, '')) : null }))} className="h-7 w-full rounded border border-[var(--mg-separator)] px-2" />
                    <input inputMode="numeric" placeholder="до" value={extra.priceTo ?? ''} onChange={e => setExtra(x => ({ ...x, priceTo: e.target.value ? Number(e.target.value.replace(/\D/g, '')) : null }))} className="h-7 w-full rounded border border-[var(--mg-separator)] px-2" />
                  </div>
                </div>
                <div className="flex min-h-0 flex-col border-t border-[var(--mg-separator)] p-3 md:border-l md:border-t-0">
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-[.4px] text-[var(--mg-label3)]">Теги</div>
                  <input value={tagQ} onChange={e => setTagQ(e.target.value)} placeholder="Найти тег" className="mb-2 h-7 rounded border border-[var(--mg-separator)] px-2 text-[12.5px]" />
                  <div className="min-h-0 flex-1 overflow-y-auto pr-1">
                    {options.tagCounts.filter(([t]) => !TECH_TAG.test(t) && (!tagQ || t.toLowerCase().includes(tagQ.toLowerCase()))).map(([t, n]) => {
                      const on = (extra.tags ?? []).includes(t)
                      return (
                        <button key={t} onClick={() => toggle('tags', t)} className={`flex w-full items-center gap-2 rounded px-1 py-[3px] text-left hover:bg-[var(--mg-fill2)] ${on ? 'bg-[var(--mg-separator)]' : ''}`}>
                          <span className={`truncate rounded px-1.5 text-[12px] leading-5 ${TAG_TONES[hash(t) % TAG_TONES.length]} ${on ? 'ring-[1.5px] ring-current' : ''}`}>{t}</span>
                          <span className="ml-auto tabular-nums text-[11.5px] text-[var(--mg-label3)]">{n}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
              <div className="flex flex-none items-center justify-end gap-2 border-t border-[var(--mg-separator)] px-3 py-2">
                <span className="mr-auto text-[12px] text-[var(--mg-label3)]">Найдено: {columns.reduce((a, c) => a + c.cards.length, 0)}</span>
                <button onClick={reset} className="rounded px-3 py-1 text-[12.5px] text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)]">Сбросить</button>
                <button onClick={() => setOpen(false)} className="rounded bg-[var(--mg-tint)] px-3 py-1 text-[12.5px] text-[var(--mg-onTint)]">Готово</button>
              </div>
            </div>
          )}
        </div>
        {board?.seeAll && (
          <div role="group" aria-label="Чьи сделки" className="flex h-8 flex-none items-center rounded-[9px] bg-[var(--mg-fill2)] p-0.5 text-[13px]">
            {([['all', 'Все'], ['mine', 'Мои']] as const).map(([k, l]) => {
              const on = k === 'mine' ? preset === 'mine' : preset !== 'mine'
              return (
                <button key={k} onClick={() => pickWho(k)} aria-pressed={on}
                  className={`h-7 rounded-[7px] px-3 ${on ? 'bg-[var(--mg-surface)] font-medium shadow-[0_1px_2px_rgba(0,0,0,.12)]' : 'text-[var(--mg-label2)] hover:text-[var(--mg-label)]'}`}>{l}</button>
              )
            })}
          </div>
        )}
        {board && (
          <span className="ml-auto hidden items-center gap-1.5 whitespace-nowrap tabular-nums text-[var(--mg-label2)] lg:flex">
            {shownOpen} {plural(shownOpen)}: {rub(openCols.reduce((a, c) => a + columnTotal(c.cards), 0))}
            <button onClick={refresh} disabled={loading} title={board.canPullAmo ? `Сделки amo — снимок на ${tm(board.fetchedAt)}. Нажать — заново забрать из amo (до 20 с)` : `Сделки amo — снимок на ${tm(board.fetchedAt)}. Нажать — обновить экран`}
              className="grid h-7 w-7 place-items-center rounded-[8px] text-[var(--mg-label3)] hover:bg-[var(--mg-fill2)] hover:text-[var(--mg-label)] disabled:animate-spin">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M13.5 8a5.5 5.5 0 11-1.6-3.9" /><path d="M13.5 2.5v3h-3" /></svg>
            </button>
          </span>
        )}
        <button onClick={() => setCreating(true)} disabled={!board}
          className="ml-auto h-9 whitespace-nowrap rounded-[8px] border border-[var(--mg-blue)] bg-[var(--mg-blue)] px-2.5 text-[13px] font-semibold text-white hover:bg-[#184f9f] disabled:opacity-40 lg:ml-0">+ Новая сделка</button>
      </div>

      {board && (
        <div role="group" aria-label="Быстрые фильтры по задачам" className="flex flex-none flex-wrap items-center gap-1.5 border-b border-[var(--mg-separator)] bg-[var(--mg-surface)] px-3 py-1.5 md:px-4">
          <OriginFilter value={origin} onChange={v => { revealTaskMatches.current = true; setOrigin(v) }} />
          {!filter.status && <span className="mr-1 text-[12px] text-[var(--mg-label2)]">Задачи</span>}
          {!filter.status && QUICK_TASKS.map(({ key, label, tone }) => (
            <button type="button" key={key} aria-pressed={taskFocus === key}
              onClick={() => {
                revealTaskMatches.current = taskFocus !== key
                setExtra(x => ({ ...x, task: taskFocus === key ? 'any' : key }))
                setOpen(false)
              }}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-[7px] border px-2 text-[12px] font-medium focus-visible:outline-2 focus-visible:outline-[var(--mg-blue)] ${taskFocus === key ? 'border-current' : 'border-transparent hover:border-current'} ${tone}`}>
              {label}<span className="tabular-nums">{taskCounts[key]}</span>
            </button>
          ))}
        </div>
      )}
      {taskFocus && !filter.status && shownOpen === 0 && (
        <p role="status" className="mx-3 mt-2.5 text-[13px] text-[var(--mg-label2)] md:mx-4">По этому фильтру нет открытых сделок.</p>
      )}

      {moveErr && (
        <div role="alert" className="mx-3 mt-2.5 flex items-center gap-2 rounded-[8px] bg-[var(--mg-redBg)] px-3 py-2 text-[13px] text-[var(--mg-red)] md:mx-4">
          <span className="min-w-0 flex-1">{moveErr}</span>
          <button onClick={() => setMoveErr(null)} aria-label="Скрыть" className="grid h-6 w-6 place-items-center rounded text-[16px] leading-none hover:bg-[#f9d6d1]">×</button>
        </div>
      )}
      {err && <LoadFail title={board ? 'Не обновилось' : 'Сделки не загрузились'} reason={err} onRetry={() => { setErr(null); refresh() }} className="mx-3 mt-2.5 md:mx-4" />}
      {!board && !err && <BoardSkeleton />}

      {board && (
        <div ref={boardRef} className="min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overflow-y-hidden p-2 md:snap-proximity md:px-3 md:pb-3 md:pt-2.5">
          <div className="flex h-full w-max gap-2">
          {columns.map(col => {
            const thin = col.cards.length === 0 && col.kind === 'open'
            const zoneLabel = col.zone ? `${col.zone} · ${ZONE_NAME[col.zone]}` : col.kind === 'open' ? 'вне зон' : `итог · ${board.closedDays} дн.`
            const zc = col.kind === 'won' ? 'var(--mg-green)' : col.kind === 'lost' ? 'var(--mg-label3)' : ZONE_COLOR[col.zone ?? 0] ?? 'var(--mg-separator)'
            return (
              <section key={col.id}
                onDragOver={e => { if (drag && drag.stageId !== col.id) { e.preventDefault(); setOver(col.id) } }}
                onDragLeave={() => setOver(o => (o === col.id ? null : o))}
                onDrop={e => { e.preventDefault(); setOver(null); if (drag) move(drag, col); setDrag(null) }}
                data-empty={thin ? '1' : undefined} className={`flex min-h-0 flex-none snap-start flex-col rounded-[8px] ${thin ? 'w-[132px]' : 'w-[300px] md:w-[232px]'} ${over === col.id ? 'bg-[#dfe7f3] ring-2 ring-[var(--mg-blue)]/40' : ''}`}>
                <header className={`mb-2 px-1 pb-2 pt-1 text-center ${col.kind === 'won' ? 'rounded-t-md bg-[var(--mg-greenBg)]' : ''}`} style={{ borderBottom: `3px solid ${zc}` }}>
                  {thin ? (
                    // Узкая пустая колонка: название этапа в две строки вместо «ПОЛУЧЕНА НОВАЯ …»; высота — как у соседних шапок.
                    <div className="flex h-[32px] items-end justify-center" title={`${zoneLabel} · ${col.name}`}>
                      <span className="line-clamp-2 text-[10.5px] font-semibold uppercase leading-[13px] tracking-[.2px] text-[var(--mg-label2)]">{col.name}</span>
                    </div>
                  ) : <>
                    <div className="text-[10px] uppercase tracking-[.3px] text-[var(--mg-label3)]">{zoneLabel}</div>
                    <div className="truncate text-[11.5px] font-semibold uppercase tracking-[.3px]" title={col.name}>{col.name}</div>
                  </>}
                  <div className="mt-0.5 text-[12px] tabular-nums text-[var(--mg-label2)]">{col.cards.length} {plural(col.cards.length)}: {rub(columnTotal(col.cards))}</div>
                </header>
                <div className="min-h-0 flex-1 overflow-y-auto pb-1">
                  {col.cards.map(c => <DealCard key={`${c.origin}-${c.id}`} c={c} kind={col.kind} now={now} sig={c.phones.map(p => signals[p]).find(Boolean) ?? null}
                    onDragStart={() => setDrag(c)} onDragEnd={() => { setDrag(null); setOver(null) }} />)}
                  {col.cards.length === 0 && <div className="rounded-[8px] border border-dashed border-[var(--mg-separator)] px-1 py-2.5 text-center text-[11px] text-[var(--mg-label3)]">Пусто</div>}
                </div>
              </section>
            )
          })}
          </div>
        </div>
      )}

      {creating && board && (
        <NewDealModal board={board} all={all} prefill={prefill}
          onClose={() => { setCreating(false); if (prefill) { setPrefill(null); router.replace('/crm/pipeline') } }} />
      )}
      {losing && board && (
        <LossModal reasons={[...LOSS_REASONS]} onClose={() => setLosing(null)}
          onPick={reason => {
            const col = board.columns.find(c => c.kind === 'lost')
            const card = all.find(x => x.origin === 'app' && x.id === losing.id)
            setLosing(null)
            if (col && card) move(card, col, reason)
          }} />
      )}
    </div>
  )
}

// Пока сделки едут из amo (первый раз до 20 с): колонки той же формы, что воронка, — экран не прыгает.
function BoardSkeleton() {
  return (
    <div role="status" aria-label="Загружаю сделки" className="flex min-h-0 flex-1 flex-col overflow-hidden p-2 md:px-3 md:pb-3 md:pt-2.5">
      <p className="mb-1.5 px-1 text-[12px] text-[var(--mg-label3)]">Загружаю сделки из amo — первый раз до 20 секунд, дальше сразу</p>
      <div className="flex min-h-0 flex-1 gap-2">
        {[4, 3, 5, 2, 4, 3].map((n, i) => (
          <section key={i} className="flex w-[300px] flex-none flex-col md:w-[232px]">
            <header className="mb-2 flex flex-col items-center gap-1.5 px-1 pb-2 pt-1" style={{ borderBottom: `3px solid ${ZONE_COLOR[i < 3 ? 1 : 2]}` }}>
              <Bar w={84} h={8} /><Bar w={120} h={10} /><Bar w={96} h={9} />
            </header>
            {Array.from({ length: n }, (_, j) => (
              <div key={j} className="mb-1.5 grid grid-cols-[30px_1fr] gap-x-2 rounded-[8px] border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-2.5 py-[9px]">
                <Bar w={30} h={30} className="rounded-full" />
                <span className="space-y-1.5 pt-0.5"><Bar w="60%" h={9} /><Bar w="85%" h={11} /><Bar w="45%" h={9} /></span>
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  )
}

function Chips({ values, on, onToggle, counts }: { values: string[]; on: string[]; onToggle: (v: string) => void; counts?: Map<string, number> }) {
  if (values.length === 0) return <span className="pt-1 text-[var(--mg-label3)]">нет</span>
  return (
    <div className="flex flex-wrap gap-1">
      {values.map(v => (
        <button key={v} onClick={() => onToggle(v)}
          className={`rounded px-1.5 text-[11.5px] leading-5 ${TAG_TONES[hash(v) % TAG_TONES.length]} ${on.includes(v) ? 'font-semibold ring-[1.5px] ring-current' : 'hover:ring-1 hover:ring-current/40'}`}>{v}{counts?.get(v) != null && <span className="ml-1 opacity-70">{counts.get(v)}</span>}</button>
      ))}
    </div>
  )
}

function DealCard({ c, kind, now, sig, onDragStart, onDragEnd }: { c: BoardCard; kind: BoardColumn['kind']; now: number; sig: Signal | null; onDragStart: () => void; onDragEnd: () => void }) {
  const app = c.origin === 'app'
  // Старые снимки amo могут ещё содержать внешний URL, новые ведут в /crm/lead/…
  const externalAmo = !app && /^https?:\/\//i.test(c.url)
  // Сигналы возвращаются только для контактов, доступных в «Входящих».
  const inboxId = sig && Number.isSafeInteger(sig.c) && sig.c > 0 ? sig.c : null
  const lateDays = c.taskAt ? Math.floor((now - Date.parse(c.taskAt)) / 86_400_000) : 0
  const task =
    kind !== 'open' ? null
      : c.taskState === 'none' ? { cls: 'bg-[var(--mg-orangeBg)] text-[var(--mg-orange)]', t: 'Без задачи' }
        : c.taskState === 'late' ? { cls: 'bg-[var(--mg-redBg)] text-[var(--mg-red)]', t: lateDays > 0 ? `Просрочено · ${lateDays} дн.` : 'Просрочено' }
          : c.taskState === 'today' ? { cls: 'text-[var(--mg-green)]', t: c.taskAt ? 'Сегодня · ' + new Date(c.taskAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' }) : 'Сегодня' }
            : { cls: 'text-[var(--mg-green)]', t: c.taskAt ? dt(c.taskAt) : '' }
  // № заказа стоит отдельно жирным — из названия убираем его повтор («Заказ 0249-0 · …»).
  const title = c.orderNo ? c.name.replace(new RegExp(`^\\s*(заказ\\s*)?№?\\s*${c.orderNo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[·:—-]?\\s*`, 'i'), '') || c.name : c.name
  const who = (c.contact && !CALL_NAME.test(c.contact) ? c.contact : null) ?? (sig?.n && !CALL_NAME.test(sig.n) ? sig.n : null) ?? fmtPhone(c.phones[0]) ?? c.contact ?? 'без контакта'
  return (
    <article
      draggable={app} onDragStart={app ? e => { e.dataTransfer.effectAllowed = 'move'; onDragStart() } : undefined} onDragEnd={onDragEnd}
      title={app ? 'Сделка в приложении: можно перетащить на другой этап' : externalAmo ? 'Откроется в amoCRM в новой вкладке' : 'Откроется карточка сделки (этап меняется в amo)'}
      className={`relative mb-2 grid grid-cols-[30px_1fr] gap-x-2 rounded-[10px] border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-2.5 py-[9px] hover:border-[var(--mg-label3)] ${app ? 'cursor-grab' : ''}`}>
      <span className="grid h-[30px] w-[30px] place-items-center rounded-full text-[12px] font-semibold text-white" style={{ background: AVA[hash(who) % AVA.length] }}>
        {who.replace(/^\+7\s?/, '')[0]?.toUpperCase() ?? '?'}
      </span>
      <span className="min-w-0">
        <span className="flex justify-between gap-1.5 text-[12px] text-[var(--mg-label2)]">
          <span className="truncate" title={who}>{who}</span>
          <span className="whitespace-nowrap text-[11.5px] tabular-nums text-[var(--mg-label3)]">{dt(kind === 'open' ? c.createdAt : c.closedAt ?? c.updatedAt)}</span>
        </span>
        <span className="mt-px flex items-center gap-1 text-[13px] text-[var(--mg-blue)]">
          {c.orderNo && <span title="№ заказа" className="shrink-0 font-semibold tabular-nums text-[var(--mg-label)]">{c.orderNo}</span>}
          <a href={c.url} draggable={false} title={c.name}
            target={externalAmo ? '_blank' : undefined} rel={externalAmo ? 'noopener noreferrer' : undefined}
            aria-label={externalAmo ? `${title} · amoCRM, новая вкладка` : undefined}
            className="line-clamp-2 font-semibold leading-snug after:absolute after:inset-0 after:rounded-[10px] focus-visible:after:outline-2 focus-visible:after:outline-[var(--mg-blue)]">{title}</a>
          {externalAmo && <span aria-hidden className="shrink-0 text-[11px] text-[var(--mg-label2)]">amo ↗</span>}
        </span>
        <span className="mt-px block truncate text-[12px] text-[var(--mg-label2)]">{c.responsible ?? 'ответственный не найден'}</span>
        {app && c.nextTitle && kind === 'open' && <span title={c.nextTitle} className={`mt-0.5 block truncate text-[12px] ${c.taskState === 'late' ? 'text-[var(--mg-red)]' : 'text-[var(--mg-label2)]'}`}>→ {c.nextTitle}</span>}
        {c.lossReason && <span title={c.lossReason} className="mt-0.5 block truncate text-[12px] text-[var(--mg-red)]">{c.lossReason}</span>}
        <span className="mt-[5px] flex flex-wrap items-center gap-1 text-[12px]">
          {c.price ? <span className="mr-0.5 tabular-nums text-[var(--mg-label3)]">{rub(c.price)}</span> : null}
          {c.tags.filter(t => !TECH_TAG.test(t)).map(t => <span key={t} className={`whitespace-nowrap rounded-[3px] border px-[5px] text-[11px] leading-4 ${tagCls(t)}`}>{t}</span>)}
          {task && task.t && <span title={c.taskAt ? `Срок: ${tm(c.taskAt)} МСК` : undefined} className={`ml-auto inline-flex items-center whitespace-nowrap rounded px-1 text-[11px] font-medium ${task.cls}`}>{task.t}</span>}
        </span>
        {inboxId !== null && <a href={`/crm/inbox?c=${inboxId}`} draggable={false}
          className="relative z-10 mt-2 inline-flex min-h-8 max-w-full items-center gap-1 rounded px-1 text-[12px] font-medium text-[var(--mg-blue)] hover:underline focus-visible:outline-2 focus-visible:outline-[var(--mg-blue)]"
          aria-label={`Открыть переписку · ${who}`}>Переписка <span aria-hidden>↗</span></a>}
        {kind === 'open' && sig && <SignalTag sig={sig} now={now} />}
      </span>
    </article>
  )
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="crm-in max-h-[92vh] w-[520px] max-w-full overflow-y-auto rounded-lg bg-[var(--mg-surface)] shadow-[0_16px_48px_rgba(0,0,0,.2)]">
        <div className="flex items-center justify-between border-b border-[var(--mg-separator)] px-4 py-3">
          <div className="text-[15px] font-semibold">{title}</div>
          <button onClick={onClose} className="text-[18px] leading-none text-[var(--mg-label3)] hover:text-[var(--mg-label)]">×</button>
        </div>
        {children}
      </div>
    </div>
  )
}

function NewDealModal({ board, all, prefill, onClose }: { board: Board; all: BoardCard[]; prefill: Prefill | null; onClose: () => void }) {
  const router = useRouter()
  const openStages = board.stages.filter(s => s !== WON_STAGE)
  const [f, setF] = useState({ client_name: prefill?.client_name ?? '', phone: prefill?.phone ?? '', product: '', price: '', stage: initialDealStage(openStages) ?? '', manager_id: '', comment: '' })
  const [tags, setTags] = useState<string[]>(prefill?.tags ?? [])
  const [next, setNext] = useState(defaultNextStep)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(x => ({ ...x, [k]: e.target.value }))
  const digits = f.phone.replace(/\D/g, '').slice(-10)
  // Тот же номер уже есть в воронке — показать, чтобы не завести дубль.
  const dupes = digits.length === 10 ? all.filter(c => c.phones.includes(digits)).slice(0, 3) : []
  const submit = async () => {
    setBusy(true); setError(null)
    const r = await fetch('/api/crm/deals', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...f, tags, price: f.price.replace(/\D/g, ''), next, contact_id: prefill?.contactId ?? null }),
    }).catch(() => null)
    const j = await r?.json().catch(() => null)
    if (!r || !j || (r.ok && !j.id)) {
      setBusy(false)
      setError('Создание не подтверждено. Проверьте воронку по телефону перед повторной попыткой.')
      return
    }
    if (!r.ok) { setBusy(false); setError(r.status < 500 && j.error ? j.error : 'Не удалось создать сделку. Проверьте воронку.'); return }
    if (j.warning) toast.error('Сделка создана частично', { detail: 'Проверьте следующий шаг, примечание и историю этапов.' })
    router.push(`/crm/deal/${j.id}`)
  }
  const input = 'h-8 w-full rounded-[8px] border border-[var(--mg-separator)] px-2.5 text-[13px] outline-none focus:border-[var(--mg-label3)]'
  return (
    <Modal title="Новая сделка" onClose={onClose}>
      <div className="grid grid-cols-[120px_1fr] items-center gap-x-3 gap-y-2.5 px-4 py-3 text-[13px]">
        <span className="text-[var(--mg-label3)]">Клиент</span>
        <input autoFocus value={f.client_name} onChange={set('client_name')} placeholder="Имя" className={input} />
        <span className="text-[var(--mg-label3)]">Телефон</span>
        <input value={f.phone} onChange={set('phone')} inputMode="tel" placeholder="+7" className={input} />
        {dupes.length > 0 && <>
          <span />
          <div className="rounded-[8px] bg-[#fbf1e8] px-2.5 py-1.5 text-[12px] text-[#9a5a2d]">
            Этот номер уже в воронке: {dupes.map(d => <a key={`${d.origin}-${d.id}`} href={d.url} className="underline">{d.name}</a>).reduce<React.ReactNode[]>((a, x, i) => (i ? [...a, ', ', x] : [x]), [])}
          </div>
        </>}
        <span className="self-start pt-1 text-[var(--mg-label3)]">Откуда <span className="text-[#c0392b]">*</span></span>
        <div className="flex flex-wrap gap-1">
          {SOURCE_TAGS.map(t => (
            <button key={t} type="button" onClick={() => setTags(x => (x.includes(t) ? x.filter(y => y !== t) : [...x, t]))}
              className={`rounded px-2 text-[12px] leading-6 ${TAG_TONES[hash(t) % TAG_TONES.length]} ${tags.includes(t) ? 'ring-[1.5px] ring-current' : 'opacity-55 hover:opacity-100'}`}>{t}</button>
          ))}
        </div>
        <span className="self-start pt-1 text-[var(--mg-label3)]">Изделие</span>
        <div className="flex flex-wrap gap-1">
          {PRODUCTS.map(p => (
            <button key={p} type="button" onClick={() => setF(x => ({ ...x, product: x.product === p ? '' : p }))}
              className={`rounded border px-2 text-[12px] leading-6 ${f.product === p ? 'border-[var(--mg-label)] bg-[var(--mg-tint)] text-[var(--mg-onTint)]' : 'border-[var(--mg-separator)] hover:border-[var(--mg-label3)]'}`}>{p}</button>
          ))}
        </div>
        <span className="text-[var(--mg-label3)]">Бюджет, ₽</span>
        <input value={f.price} onChange={set('price')} inputMode="numeric" placeholder="если клиент назвал" className={input} />
        <span className="text-[var(--mg-label3)]">Этап</span>
        <select value={f.stage} onChange={set('stage')} className={input}>
          {openStages.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <span className="text-[var(--mg-label3)]">Ответственный</span>
        <select value={f.manager_id} onChange={set('manager_id')} className={input}>
          <option value="">я</option>
          {board.staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <span className="self-start pt-1 text-[var(--mg-label3)]">Следующий шаг <span className="text-[#c0392b]">*</span></span>
        <NextStepPicker value={next} onChange={setNext} />
        <span className="self-start pt-1 text-[var(--mg-label3)]">Комментарий</span>
        <textarea value={f.comment} onChange={set('comment')} rows={3} placeholder="Что хочет клиент, размеры, адрес" className="w-full rounded-[8px] border border-[var(--mg-separator)] px-2.5 py-1.5 text-[13px] outline-none focus:border-[var(--mg-label3)]" />
      </div>
      {error && <div className="mx-4 mb-2 rounded-[8px] bg-[#fdf0ee] px-3 py-2 text-[12.5px] text-[#a3322a]">{error}</div>}
      <div className="flex items-center justify-between gap-2 border-t border-[var(--mg-separator)] px-4 py-3">
        <span className="text-[11.5px] text-[var(--mg-label3)]">Сделка заводится только в приложении, в amo не попадёт</span>
        <div className="flex gap-2">
          <button onClick={onClose} className="rounded-[8px] px-3 py-1.5 text-[13px] text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)]">Отмена</button>
          <button onClick={submit} disabled={busy || tags.length === 0 || (!f.client_name.trim() && !f.phone.trim())}
            className="rounded-[8px] bg-[var(--mg-tint)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--mg-onTint)] disabled:opacity-40">{busy ? 'Сохраняю…' : 'Создать'}</button>
        </div>
      </div>
    </Modal>
  )
}

function LossModal({ reasons, onPick, onClose }: { reasons: string[]; onPick: (r: string) => void; onClose: () => void }) {
  const [own, setOwn] = useState('')
  return (
    <Modal title="Почему не реализована?" onClose={onClose}>
      <div className="flex flex-col p-2">
        {reasons.map(r => (
          <button key={r} onClick={() => onPick(r)} className="rounded px-3 py-2 text-left text-[13px] hover:bg-[var(--mg-fill2)]">{r}</button>
        ))}
        <div className="mt-1 flex gap-2 border-t border-[var(--mg-separator)] px-1 pt-2">
          <input value={own} onChange={e => setOwn(e.target.value)} placeholder="Своя причина" className="h-8 flex-1 rounded-[8px] border border-[var(--mg-separator)] px-2.5 text-[13px] outline-none" />
          <button disabled={!own.trim()} onClick={() => onPick(own.trim())} className="rounded-[8px] bg-[var(--mg-tint)] px-3 text-[13px] text-[var(--mg-onTint)] disabled:opacity-40">Готово</button>
        </div>
      </div>
    </Modal>
  )
}

// Что с клиентом сейчас — те же правила, что во «Входящих» (рабочие минуты 9–18 МСК).
function SignalTag({ sig, now }: { sig: Signal; now: number }) {
  if (sig.s === 'missed') return <span className="mt-[5px] inline-block rounded bg-[var(--mg-redBg)] px-1.5 text-[11px] font-semibold leading-[18px] text-[var(--mg-red)]">пропущенный</span>
  if (sig.s === 'waiting' && sig.since) {
    const min = workMinutesBetween(new Date(sig.since), new Date(now))
    const lvl = timerLevel(min, sig.repeat ? 'repeat' : 'new')
    const cls = lvl === 'late' ? 'bg-[var(--mg-redBg)] text-[var(--mg-red)]' : lvl === 'warn' ? 'bg-[var(--mg-orangeBg)] text-[var(--mg-orange)]' : 'bg-[var(--mg-fill2)] text-[var(--mg-label2)]'
    return <span className={`mt-[5px] inline-block rounded px-1.5 text-[11px] font-semibold leading-[18px] ${cls}`}>{sig.repeat ? 'ждёт ответа' : 'новый, ждёт'} {waitLabel(min, sig.since, new Date(now))}</span>
  }
  if (sig.s === 'ball') {
    const d = Math.floor((now - Date.parse(sig.at)) / 86_400_000)
    return <span className="mt-[5px] inline-block rounded bg-[var(--mg-orangeBg)] px-1.5 text-[11px] font-semibold leading-[18px] text-[var(--mg-orange)]">мяч у клиента {d} дн.</span>
  }
  return null
}
