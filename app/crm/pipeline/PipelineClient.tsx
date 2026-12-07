'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { columnTotal, matchCard, periodRange, PERIODS, type BoardCard, type BoardColumn, type BoardFilter, type PeriodKey } from '@/lib/crm/pipelineBoard'
import { PRODUCTS, SOURCE_TAGS, WON_STAGE } from '@/lib/crm/appDeals'
import { defaultNextStep, NextStepPicker } from './NextStepPicker'
import { LOSS_REASONS } from '@/lib/crm/lossReasons'

type Board = {
  columns: BoardColumn[]; people: string[]; stages: string[]; staff: { id: string; name: string }[]
  lossReasons: string[]; fetchedAt: string; closedDays: number
  me?: { uuid: string | null; amoId: number | null }
}

const rub = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`
const dt = (iso: string) => new Date(iso).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Moscow' })
const tm = (iso: string) => new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' })

const AVA = ['#5b7db1', '#8a6bb0', '#3f8f7a', '#b0704a', '#7a8a3f', '#b04a6b', '#4a8ab0', '#6b6b66']
const TAG_TONES = [
  'bg-[#eef3fb] text-[#2d5a9a]', 'bg-[#f3eefb] text-[#6a3f9a]', 'bg-[#eaf6f0] text-[#2f7a55]',
  'bg-[#fbf1e8] text-[#9a5a2d]', 'bg-[#fbeef2] text-[#9a2d55]', 'bg-[#f1f1ee] text-[#55554f]',
]
function hash(s: string) { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h) }
const initials = (s: string | null) => (s ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || '?'

const ZONE_BAR: Record<string, string> = { '1': 'bg-[#9a9a95]', '2': 'bg-[#d38a12]', '3': 'bg-[#2f8a4c]', won: 'bg-[#2f8a4c]', lost: 'bg-[#c0392b]', none: 'bg-[#e4e4e0]' }

type Preset = { key: string; label: string; f: BoardFilter }
type Prefill = { contactId: number; client_name: string; phone: string; tags: string[] }

// Канал первого обращения → тег источника сделки.
const CHANNEL_SOURCE: Record<string, string> = { phone: 'Входящий звонок', avito: 'Авито', site: 'Сайт' }

// Порядок и названия — как в фильтре amo, к которому привыкли менеджеры.
const PRESETS: Preset[] = [
  { key: 'all', label: 'Все сделки', f: {} },
  { key: 'mine', label: 'Только мои сделки', f: {} },
  { key: 'won', label: 'Успешно завершённые', f: { status: 'won' } },
  { key: 'lost', label: 'Нереализованные сделки', f: { status: 'lost' } },
  { key: 'notask', label: 'Без задач', f: { task: 'none' } },
  { key: 'late', label: 'Просроченные задачи', f: { task: 'late' } },
  { key: 'today', label: 'Задачи на сегодня', f: { task: 'today' } },
  { key: 'nobudget', label: 'Без бюджета', f: { noBudget: true } },
  { key: 'week', label: 'Созданы за 7 дней', f: { createdDays: 7 } },
]

export default function PipelineClient() {
  const [board, setBoard] = useState<Board | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [q, setQ] = useState('')
  const [preset, setPreset] = useState('all')
  const [extra, setExtra] = useState<BoardFilter>({})
  const [period, setPeriod] = useState<PeriodKey | ''>('')
  const [tagQ, setTagQ] = useState('')
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const boxRef = useRef<HTMLDivElement>(null)
  const [creating, setCreating] = useState(false)
  const [prefill, setPrefill] = useState<Prefill | null>(null)
  const [moveErr, setMoveErr] = useState<string | null>(null)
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
  // Телефон: один этап на экране, этапы — лентой сверху (10.6). null — первый непустой.
  const [mStage, setMStage] = useState<number | null>(null)
  const [losing, setLosing] = useState<BoardCard | null>(null)

  // Состояние меняется только в колбэке ответа, не в теле эффекта.
  const load = useCallback((fresh = false) =>
    fetch(`/api/crm/pipeline${fresh ? '?fresh=1' : ''}`, { cache: 'no-store' })
      .then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? `Ошибка ${r.status}`); return j as Board })
      .then(j => { setBoard(j); setErr(null); setNow(Date.now()) }, e => setErr((e as Error).message))
      .finally(() => setLoading(false)), [])
  useEffect(() => { load() }, [load])
  const refresh = () => { setLoading(true); load(true) }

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
  const move = async (card: BoardCard, col: BoardColumn, reason?: string) => {
    if (card.origin !== 'app' || card.stageId === col.id) return
    if (col.kind === 'lost' && !reason) { setLosing({ ...card, stageId: col.id }); return }
    const fromId = card.stageId
    const nowIso = new Date().toISOString()
    place(card, col.id, col.kind === 'open' ? { closedAt: null, lossReason: null } : { closedAt: nowIso, lossReason: reason ?? null })
    setMoveErr(null)
    const body = col.kind === 'lost' ? { lost: true, reason } : { stage: col.kind === 'won' ? WON_STAGE : col.name }
    const r = await fetch(`/api/crm/deals/${card.id}/stage`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) { place(card, fromId); setMoveErr(j.error ?? `Этап не сменился (${r.status})`) }
    else if (j.warning) setMoveErr(j.warning)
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
    ...extra,
    created: period ? periodRange(period, now) : null,
    q,
  }), [preset, extra, q, period, board, now])
  // «Успешные» и «Нереализованные» — как в amo: только закрытые, без колонок открытых этапов.
  const columns = useMemo(() => (board?.columns ?? [])
    .filter(c => !filter.status || c.kind === filter.status)
    .map(c => ({ ...c, cards: c.cards.filter(x => matchCard(x, filter, now)) })), [board, filter, now])
  const openCols = columns.filter(c => c.kind === 'open')
  const mCol = columns.find(c => c.id === mStage) ?? columns.find(c => c.cards.length > 0) ?? columns[0] ?? null
  const shownOpen = openCols.reduce((s, c) => s + c.cards.length, 0)
  const totalOpen = (board?.columns ?? []).filter(c => c.kind === 'open').reduce((s, c) => s + c.cards.length, 0)
  const chips = [
    preset !== 'all' ? PRESETS.find(p => p.key === preset)?.label : null,
    period ? PERIODS.find(p => p.key === period)?.label : null,
    extra.responsibles?.length ? `Ответственный: ${extra.responsibles.join(', ')}` : null,
    extra.createdBy?.length ? `Создал: ${extra.createdBy.join(', ')}` : null,
    extra.stageIds?.length ? `Этап: ${extra.stageIds.length}` : null,
    extra.tags?.length ? `Теги: ${extra.tags.join(', ')}` : null,
    extra.sources?.length ? `Источник: ${extra.sources.join(', ')}` : null,
    extra.products?.length ? `Изделие: ${extra.products.join(', ')}` : null,
    extra.priceFrom != null || extra.priceTo != null ? `Бюджет ${extra.priceFrom ?? 0}–${extra.priceTo ?? '∞'}` : null,
  ].filter(Boolean) as string[]
  const reset = () => { setPreset('all'); setExtra({}); setQ(''); setPeriod(''); setTagQ('') }
  const toggle = (k: 'tags' | 'sources' | 'products', v: string) =>
    setExtra(e => { const cur: string[] = e[k] ?? []; return { ...e, [k]: cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v] } })

  return (
    <div className="flex h-[calc(100vh-56px)] flex-col bg-[#f5f5f3] text-[#111110]">
      <div className="flex flex-wrap items-center gap-3 border-b border-[#e4e4e0] bg-white px-4 py-2.5">
        <div className="min-w-0">
          <div className="text-[15px] font-semibold">Воронка «Продажи»</div>
          <div className="text-[11.5px] text-[#9a9a95]">
            {board
              ? <>amo — только чтение, свои сделки — в приложении · открытых {shownOpen === totalOpen ? totalOpen : `${shownOpen} из ${totalOpen}`} · amo на {tm(board.fetchedAt)}</>
              : 'собираю сделки из amo, первый раз до 20 секунд'}
          </div>
        </div>
        <div ref={boxRef} className="relative min-w-0 w-full max-w-[560px] flex-1 sm:min-w-[260px]">
          <div className="flex h-8 cursor-text items-center gap-2 rounded-md border border-[#e4e4e0] bg-white px-2.5" onClick={() => setOpen(true)}>
            <span className="text-[#9a9a95]">⌕</span>
            {chips.map(c => <span key={c} className="whitespace-nowrap rounded bg-[#ecece8] px-1.5 text-[12px]">{c}</span>)}
            <input value={q} onChange={e => setQ(e.target.value)} onFocus={() => setOpen(true)}
              placeholder={chips.length ? '' : 'Поиск и фильтр: имя, телефон, № заказа, тег'}
              className="min-w-[80px] flex-1 bg-transparent text-[13px] outline-none placeholder:text-[#9a9a95]" />
            {(chips.length > 0 || q) && <button onClick={e => { e.stopPropagation(); reset() }} className="text-[12px] text-[#9a9a95] hover:text-[#111110]">сбросить</button>}
          </div>
          {open && board && (
            <div className="absolute left-0 top-10 z-40 grid w-[680px] max-w-[92vw] grid-cols-1 rounded-lg border border-[#e4e4e0] bg-white shadow-[0_12px_32px_rgba(0,0,0,.12)] sm:grid-cols-[190px_1fr]">
              <div className="border-b border-[#e4e4e0] p-2 sm:border-b-0 sm:border-r">
                {PRESETS.map(p => (
                  <button key={p.key} onClick={() => setPreset(p.key)}
                    className={`block w-full rounded px-2 py-1.5 text-left text-[13px] ${preset === p.key ? 'bg-[#ecece8] font-semibold' : 'hover:bg-[#f5f5f3]'}`}>{p.label}</button>
                ))}
              </div>
              <div className="grid grid-cols-[100px_1fr] items-start gap-x-2.5 gap-y-2 p-3 text-[12.5px]">
                <span className="pt-1 text-[#9a9a95]">Ответственный</span>
                <Chips values={board.people} on={extra.responsibles ?? []}
                  onToggle={v => setExtra(x => { const cur = x.responsibles ?? []; return { ...x, responsibles: cur.includes(v) ? cur.filter(y => y !== v) : [...cur, v] } })} />
                <span className="pt-1 text-[#9a9a95]">Создана</span>
                <select value={period} onChange={e => setPeriod(e.target.value as PeriodKey | '')} className="h-7 rounded border border-[#e4e4e0] px-1.5">
                  <option value="">За всё время</option>
                  {PERIODS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
                </select>
                <span className="pt-1 text-[#9a9a95]">Кем создана</span>
                <Chips values={options.creators} on={extra.createdBy ?? []}
                  onToggle={v => setExtra(x => { const cur = x.createdBy ?? []; return { ...x, createdBy: cur.includes(v) ? cur.filter(y => y !== v) : [...cur, v] } })} />
                <span className="pt-1 text-[#9a9a95]">Этап</span>
                <select multiple value={(extra.stageIds ?? []).map(String)} size={5}
                  onChange={e => setExtra(x => ({ ...x, stageIds: [...e.target.selectedOptions].map(o => Number(o.value)) }))}
                  className="rounded border border-[#e4e4e0] px-1 py-0.5">
                  {board.columns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <span className="pt-1 text-[#9a9a95]">Теги</span>
                <div className="flex flex-col gap-1">
                  <input value={tagQ} onChange={e => setTagQ(e.target.value)} placeholder="Найти тег" className="h-7 rounded border border-[#e4e4e0] px-2" />
                  <Chips values={options.tagCounts.filter(([t]) => !tagQ || t.toLowerCase().includes(tagQ.toLowerCase())).map(([t]) => t)}
                    counts={new Map(options.tagCounts)} on={extra.tags ?? []} onToggle={v => toggle('tags', v)} />
                </div>
                <span className="pt-1 text-[#9a9a95]">Источник</span>
                <Chips values={options.sources} on={extra.sources ?? []} onToggle={v => toggle('sources', v)} />
                <span className="pt-1 text-[#9a9a95]">Изделие</span>
                <Chips values={options.products} on={extra.products ?? []} onToggle={v => toggle('products', v)} />
                <span className="pt-1 text-[#9a9a95]">Бюджет, ₽</span>
                <div className="flex gap-2">
                  <input inputMode="numeric" placeholder="от" value={extra.priceFrom ?? ''} onChange={e => setExtra(x => ({ ...x, priceFrom: e.target.value ? Number(e.target.value.replace(/\D/g, '')) : null }))} className="h-7 w-full rounded border border-[#e4e4e0] px-2" />
                  <input inputMode="numeric" placeholder="до" value={extra.priceTo ?? ''} onChange={e => setExtra(x => ({ ...x, priceTo: e.target.value ? Number(e.target.value.replace(/\D/g, '')) : null }))} className="h-7 w-full rounded border border-[#e4e4e0] px-2" />
                </div>
              </div>
              <div className="col-span-full flex justify-end gap-2 border-t border-[#e4e4e0] px-3 py-2">
                <button onClick={reset} className="rounded px-3 py-1 text-[12.5px] text-[#55554f] hover:bg-[#f5f5f3]">Сбросить</button>
                <button onClick={() => setOpen(false)} className="rounded bg-[#111110] px-3 py-1 text-[12.5px] text-white">Готово</button>
              </div>
            </div>
          )}
        </div>
        <button onClick={() => setCreating(true)} disabled={!board}
          className="ml-auto rounded-md bg-[#111110] px-3 py-1.5 text-[12.5px] font-medium text-white hover:bg-[#2a2a28] disabled:opacity-40">+ Новая сделка</button>
        <button onClick={refresh} disabled={loading} className="rounded-md border border-[#e4e4e0] bg-white px-3 py-1.5 text-[12.5px] hover:bg-[#f5f5f3] disabled:opacity-50">
          {loading ? 'Загрузка…' : 'Обновить'}
        </button>
      </div>

      {moveErr && <div className="mx-4 mt-3 rounded-md border border-[#f0c9c4] bg-[#fdf0ee] px-3 py-2 text-[13px] text-[#a3322a]">{moveErr}</div>}
      {err && <div className="m-4 rounded-md border border-[#f0c9c4] bg-[#fdf0ee] px-3 py-2 text-[13px] text-[#a3322a]">{err}</div>}
      {!board && !err && <div className="p-6 text-[13px] text-[#9a9a95]">Загружаю сделки из amo — первый раз до 20 секунд, дальше сразу…</div>}

      {board && mCol && (
        <div className="flex min-h-0 flex-1 flex-col md:hidden">
          <div className="flex gap-1.5 overflow-x-auto border-b border-[#e4e4e0] bg-white px-3 py-2">
            {columns.map(col => {
              const zoneKey = col.kind !== 'open' ? col.kind : col.zone ? String(col.zone) : 'none'
              const on = col.id === mCol.id
              return (
                <button key={col.id} onClick={() => setMStage(col.id)}
                  className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] ${on ? 'border-[#111110] bg-[#111110] text-white' : 'border-[#e4e4e0] bg-white text-[#55554f]'}`}>
                  <span className={`h-2 w-2 rounded-full ${ZONE_BAR[zoneKey]}`} />
                  <span className="max-w-[160px] truncate">{col.name}</span>
                  <span className={on ? 'text-white/70' : 'text-[#9a9a95]'}>{col.cards.length}</span>
                </button>
              )
            })}
          </div>
          <div className="px-3 pb-1 pt-2 text-[12px] text-[#9a9a95]">
            {mCol.cards.length} · {rub(columnTotal(mCol.cards))}{mCol.kind !== 'open' ? ` · за ${board.closedDays} дн.` : ''} · этап меняется в карточке сделки
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
            {mCol.cards.map(c => <DealCard key={`${c.origin}-${c.id}`} c={c} kind={mCol.kind} onDragStart={() => {}} onDragEnd={() => {}} />)}
            {mCol.cards.length === 0 && <div className="py-6 text-center text-[13px] text-[#9a9a95]">пусто</div>}
          </div>
        </div>
      )}

      {board && (
        <div className="hidden min-h-0 flex-1 gap-2 overflow-x-auto p-3 md:flex">
          {columns.map(col => {
            const zoneKey = col.kind !== 'open' ? col.kind : col.zone ? String(col.zone) : 'none'
            return (
              <section key={col.id}
                onDragOver={e => { if (drag && drag.stageId !== col.id) { e.preventDefault(); setOver(col.id) } }}
                onDragLeave={() => setOver(o => (o === col.id ? null : o))}
                onDrop={e => { e.preventDefault(); setOver(null); if (drag) move(drag, col); setDrag(null) }}
                className={`flex w-[264px] shrink-0 flex-col rounded-md ${over === col.id ? 'bg-[#dfe7f3] ring-2 ring-[#1f5fbf]/40' : 'bg-[#ecece8]/60'}`}>
                <header className="px-2.5 pb-2 pt-2">
                  <div className={`mb-1.5 h-[3px] rounded ${ZONE_BAR[zoneKey]}`} title={col.zone ? `Зона ${col.zone}` : col.kind === 'open' ? 'Этап вне таблицы зон' : ''} />
                  <div className="truncate text-[12px] font-semibold uppercase tracking-wide" title={col.name}>{col.name}</div>
                  <div className="text-[11.5px] text-[#9a9a95]">
                    {col.cards.length} · {rub(columnTotal(col.cards))}{col.kind !== 'open' ? ` · за ${board.closedDays} дн.` : ''}
                  </div>
                </header>
                <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
                  {col.cards.map(c => <DealCard key={`${c.origin}-${c.id}`} c={c} kind={col.kind}
                    onDragStart={() => setDrag(c)} onDragEnd={() => { setDrag(null); setOver(null) }} />)}
                  {col.cards.length === 0 && <div className="px-1 py-3 text-center text-[12px] text-[#9a9a95]">пусто</div>}
                </div>
              </section>
            )
          })}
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

function Chips({ values, on, onToggle, counts }: { values: string[]; on: string[]; onToggle: (v: string) => void; counts?: Map<string, number> }) {
  if (values.length === 0) return <span className="pt-1 text-[#9a9a95]">нет</span>
  return (
    <div className="flex max-h-[84px] flex-wrap gap-1 overflow-y-auto">
      {values.map(v => (
        <button key={v} onClick={() => onToggle(v)}
          className={`rounded px-1.5 text-[11.5px] leading-5 ${TAG_TONES[hash(v) % TAG_TONES.length]} ${on.includes(v) ? 'ring-[1.5px] ring-current' : 'opacity-60 hover:opacity-100'}`}>{v}{counts?.get(v) != null && <span className="ml-1 opacity-70">{counts.get(v)}</span>}</button>
      ))}
    </div>
  )
}

function DealCard({ c, kind, onDragStart, onDragEnd }: { c: BoardCard; kind: BoardColumn['kind']; onDragStart: () => void; onDragEnd: () => void }) {
  const app = c.origin === 'app'
  const task =
    kind !== 'open' ? null
      : c.taskState === 'none' ? <span className="text-[#d38a12]">нет задач</span>
        : c.taskState === 'late' ? <span className="text-[#c0392b]">просрочена</span>
          : c.taskState === 'today' ? <span className="text-[#2f8a4c]">сегодня {c.taskAt ? tm(c.taskAt) : ''}</span>
            : <span className="text-[#2f8a4c]">{c.taskAt ? dt(c.taskAt) : ''}</span>
  return (
    <a href={c.url} target={app ? undefined : '_blank'} rel="noreferrer"
      draggable={app} onDragStart={app ? e => { e.dataTransfer.effectAllowed = 'move'; onDragStart() } : undefined} onDragEnd={onDragEnd}
      title={app ? 'Сделка в приложении — перетащите на другой этап' : 'Сделка в amo — откроется в amo'}
      className={`mb-1.5 grid grid-cols-[30px_1fr] gap-x-2 rounded-md border bg-white px-2.5 py-2 hover:border-[#c9c9c4] ${app ? 'cursor-grab border-l-[3px] border-[#e4e4e0] border-l-[#111110]' : 'border-[#e4e4e0]'}`}>
      <span className="grid h-[30px] w-[30px] place-items-center rounded-full text-[11.5px] font-semibold text-white" style={{ background: AVA[hash(c.responsible ?? String(c.responsibleId)) % AVA.length] }} title={c.responsible ?? ''}>
        {initials(c.responsible)}
      </span>
      <span className="min-w-0">
        <span className="flex justify-between gap-1.5 text-[12px] text-[#55554f]">
          <span className="truncate">{c.contact ?? 'без контакта'}</span>
          <span className="whitespace-nowrap text-[11.5px] text-[#9a9a95]">{dt(kind === 'open' ? c.createdAt : c.closedAt ?? c.updatedAt)}</span>
        </span>
        <span className="mt-px block truncate text-[13px] text-[#1f5fbf]" title={c.name}>{c.name}</span>
        <span className="mt-px block truncate text-[12px] text-[#55554f]">{app && <span className="mr-1 rounded bg-[#111110] px-1 text-[10.5px] text-white">приложение</span>}{c.responsible ?? 'ответственный не найден'}{c.orderNo ? ` · № ${c.orderNo}` : ''}</span>
        {app && c.nextTitle && kind === 'open' && <span className={`mt-0.5 block truncate text-[12px] ${c.taskState === 'late' ? 'text-[#c0392b]' : 'text-[#55554f]'}`}>→ {c.nextTitle}</span>}
        {c.lossReason && <span className="mt-0.5 block truncate text-[12px] text-[#a3322a]">{c.lossReason}</span>}
        <span className="mt-1.5 flex flex-wrap items-center gap-1 text-[12px]">
          {c.tags.map(t => <span key={t} className={`rounded px-1.5 text-[11px] leading-[18px] ${TAG_TONES[hash(t) % TAG_TONES.length]}`}>{t}</span>)}
          <span className="text-[#9a9a95]">{c.price ? rub(c.price) : 'без бюджета'}</span>
          {task && <span className="ml-auto whitespace-nowrap text-[11.5px]">{task}</span>}
        </span>
      </span>
    </a>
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
      <div className="max-h-[92vh] w-[520px] max-w-full overflow-y-auto rounded-lg bg-white shadow-[0_16px_48px_rgba(0,0,0,.2)]">
        <div className="flex items-center justify-between border-b border-[#e4e4e0] px-4 py-3">
          <div className="text-[15px] font-semibold">{title}</div>
          <button onClick={onClose} className="text-[18px] leading-none text-[#9a9a95] hover:text-[#111110]">×</button>
        </div>
        {children}
      </div>
    </div>
  )
}

function NewDealModal({ board, all, prefill, onClose }: { board: Board; all: BoardCard[]; prefill: Prefill | null; onClose: () => void }) {
  const router = useRouter()
  const openStages = board.stages.filter(s => s !== WON_STAGE)
  const [f, setF] = useState({ client_name: prefill?.client_name ?? '', phone: prefill?.phone ?? '', product: '', price: '', stage: openStages[0] ?? '', manager_id: '', comment: '' })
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
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) { setBusy(false); setError(j.error ?? `Не сохранилось (${r.status})`); return }
    router.push(`/deal/${j.id}`)
  }
  const input = 'h-8 w-full rounded-md border border-[#e4e4e0] px-2.5 text-[13px] outline-none focus:border-[#9a9a95]'
  return (
    <Modal title="Новая сделка" onClose={onClose}>
      <div className="grid grid-cols-[120px_1fr] items-center gap-x-3 gap-y-2.5 px-4 py-3 text-[13px]">
        <span className="text-[#9a9a95]">Клиент</span>
        <input autoFocus value={f.client_name} onChange={set('client_name')} placeholder="Имя" className={input} />
        <span className="text-[#9a9a95]">Телефон</span>
        <input value={f.phone} onChange={set('phone')} inputMode="tel" placeholder="+7" className={input} />
        {dupes.length > 0 && <>
          <span />
          <div className="rounded-md bg-[#fbf1e8] px-2.5 py-1.5 text-[12px] text-[#9a5a2d]">
            Этот номер уже в воронке: {dupes.map(d => <a key={`${d.origin}-${d.id}`} href={d.url} target={d.origin === 'amo' ? '_blank' : undefined} rel="noreferrer" className="underline">{d.name}</a>).reduce<React.ReactNode[]>((a, x, i) => (i ? [...a, ', ', x] : [x]), [])}
          </div>
        </>}
        <span className="self-start pt-1 text-[#9a9a95]">Откуда <span className="text-[#c0392b]">*</span></span>
        <div className="flex flex-wrap gap-1">
          {SOURCE_TAGS.map(t => (
            <button key={t} type="button" onClick={() => setTags(x => (x.includes(t) ? x.filter(y => y !== t) : [...x, t]))}
              className={`rounded px-2 text-[12px] leading-6 ${TAG_TONES[hash(t) % TAG_TONES.length]} ${tags.includes(t) ? 'ring-[1.5px] ring-current' : 'opacity-55 hover:opacity-100'}`}>{t}</button>
          ))}
        </div>
        <span className="self-start pt-1 text-[#9a9a95]">Изделие</span>
        <div className="flex flex-wrap gap-1">
          {PRODUCTS.map(p => (
            <button key={p} type="button" onClick={() => setF(x => ({ ...x, product: x.product === p ? '' : p }))}
              className={`rounded border px-2 text-[12px] leading-6 ${f.product === p ? 'border-[#111110] bg-[#111110] text-white' : 'border-[#e4e4e0] hover:border-[#9a9a95]'}`}>{p}</button>
          ))}
        </div>
        <span className="text-[#9a9a95]">Бюджет, ₽</span>
        <input value={f.price} onChange={set('price')} inputMode="numeric" placeholder="если клиент назвал" className={input} />
        <span className="text-[#9a9a95]">Этап</span>
        <select value={f.stage} onChange={set('stage')} className={input}>
          {openStages.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <span className="text-[#9a9a95]">Ответственный</span>
        <select value={f.manager_id} onChange={set('manager_id')} className={input}>
          <option value="">я</option>
          {board.staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <span className="self-start pt-1 text-[#9a9a95]">Следующий шаг <span className="text-[#c0392b]">*</span></span>
        <NextStepPicker value={next} onChange={setNext} />
        <span className="self-start pt-1 text-[#9a9a95]">Комментарий</span>
        <textarea value={f.comment} onChange={set('comment')} rows={3} placeholder="Что хочет клиент, размеры, адрес" className="w-full rounded-md border border-[#e4e4e0] px-2.5 py-1.5 text-[13px] outline-none focus:border-[#9a9a95]" />
      </div>
      {error && <div className="mx-4 mb-2 rounded-md bg-[#fdf0ee] px-3 py-2 text-[12.5px] text-[#a3322a]">{error}</div>}
      <div className="flex items-center justify-between gap-2 border-t border-[#e4e4e0] px-4 py-3">
        <span className="text-[11.5px] text-[#9a9a95]">Сделка заводится только в приложении, в amo не попадёт</span>
        <div className="flex gap-2">
          <button onClick={onClose} className="rounded-md px-3 py-1.5 text-[13px] text-[#55554f] hover:bg-[#f5f5f3]">Отмена</button>
          <button onClick={submit} disabled={busy || tags.length === 0 || (!f.client_name.trim() && !f.phone.trim())}
            className="rounded-md bg-[#111110] px-3.5 py-1.5 text-[13px] font-medium text-white disabled:opacity-40">{busy ? 'Сохраняю…' : 'Создать'}</button>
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
          <button key={r} onClick={() => onPick(r)} className="rounded px-3 py-2 text-left text-[13px] hover:bg-[#f5f5f3]">{r}</button>
        ))}
        <div className="mt-1 flex gap-2 border-t border-[#e4e4e0] px-1 pt-2">
          <input value={own} onChange={e => setOwn(e.target.value)} placeholder="Своя причина" className="h-8 flex-1 rounded-md border border-[#e4e4e0] px-2.5 text-[13px] outline-none" />
          <button disabled={!own.trim()} onClick={() => onPick(own.trim())} className="rounded-md bg-[#111110] px-3 text-[13px] text-white disabled:opacity-40">Готово</button>
        </div>
      </div>
    </Modal>
  )
}
