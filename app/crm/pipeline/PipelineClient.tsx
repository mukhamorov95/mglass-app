'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { columnTotal, matchCard, type BoardCard, type BoardColumn, type BoardFilter } from '@/lib/crm/pipelineBoard'

type Board = { columns: BoardColumn[]; people: { id: number; name: string }[]; fetchedAt: string; closedDays: number }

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
const PRESETS: Preset[] = [
  { key: 'all', label: 'Все сделки', f: {} },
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
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const boxRef = useRef<HTMLDivElement>(null)

  // Состояние меняется только в колбэке ответа, не в теле эффекта.
  const load = useCallback((fresh = false) =>
    fetch(`/api/crm/pipeline${fresh ? '?fresh=1' : ''}`, { cache: 'no-store' })
      .then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? `Ошибка ${r.status}`); return j as Board })
      .then(j => { setBoard(j); setErr(null); setNow(Date.now()) }, e => setErr((e as Error).message))
      .finally(() => setLoading(false)), [])
  useEffect(() => { load() }, [load])
  const refresh = () => { setLoading(true); load(true) }

  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (open && boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown); document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  const all = useMemo(() => board?.columns.flatMap(c => c.cards) ?? [], [board])
  const options = useMemo(() => {
    const count = (xs: (string | null)[]) => {
      const m = new Map<string, number>()
      for (const x of xs) if (x) m.set(x, (m.get(x) ?? 0) + 1)
      return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([v]) => v)
    }
    return {
      tags: count(all.flatMap(c => c.tags)),
      sources: count(all.map(c => c.source)),
      products: count(all.flatMap(c => (c.product ? c.product.split(', ') : []))),
    }
  }, [all])

  const filter: BoardFilter = useMemo(() => ({ ...PRESETS.find(p => p.key === preset)?.f, ...extra, q }), [preset, extra, q])
  const columns = useMemo(() => (board?.columns ?? []).map(c => ({ ...c, cards: c.cards.filter(x => matchCard(x, filter, now)) })), [board, filter, now])
  const openCols = columns.filter(c => c.kind === 'open')
  const shownOpen = openCols.reduce((s, c) => s + c.cards.length, 0)
  const totalOpen = (board?.columns ?? []).filter(c => c.kind === 'open').reduce((s, c) => s + c.cards.length, 0)
  const chips = [
    preset !== 'all' ? PRESETS.find(p => p.key === preset)?.label : null,
    extra.responsibleIds?.length ? `Ответственный: ${extra.responsibleIds.length}` : null,
    extra.stageIds?.length ? `Этап: ${extra.stageIds.length}` : null,
    extra.tags?.length ? `Теги: ${extra.tags.join(', ')}` : null,
    extra.sources?.length ? `Источник: ${extra.sources.join(', ')}` : null,
    extra.products?.length ? `Изделие: ${extra.products.join(', ')}` : null,
    extra.priceFrom != null || extra.priceTo != null ? `Бюджет ${extra.priceFrom ?? 0}–${extra.priceTo ?? '∞'}` : null,
  ].filter(Boolean) as string[]
  const reset = () => { setPreset('all'); setExtra({}); setQ('') }
  const toggle = (k: 'tags' | 'sources' | 'products', v: string) =>
    setExtra(e => { const cur: string[] = e[k] ?? []; return { ...e, [k]: cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v] } })

  return (
    <div className="flex h-[calc(100vh-56px)] flex-col bg-[#f5f5f3] text-[#111110]">
      <div className="flex flex-wrap items-center gap-3 border-b border-[#e4e4e0] bg-white px-4 py-2.5">
        <div className="min-w-0">
          <div className="text-[15px] font-semibold">Воронка «Продажи»</div>
          <div className="text-[11.5px] text-[#9a9a95]">
            из amoCRM, только чтение · открытых {shownOpen === totalOpen ? totalOpen : `${shownOpen} из ${totalOpen}`}
            {board ? ` · обновлено ${tm(board.fetchedAt)}` : ''}
          </div>
        </div>
        <div ref={boxRef} className="relative min-w-[260px] max-w-[560px] flex-1">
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
                <select multiple value={(extra.responsibleIds ?? []).map(String)} size={Math.min(5, board.people.length)}
                  onChange={e => setExtra(x => ({ ...x, responsibleIds: [...e.target.selectedOptions].map(o => Number(o.value)) }))}
                  className="rounded border border-[#e4e4e0] px-1 py-0.5">
                  {board.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <span className="pt-1 text-[#9a9a95]">Этап</span>
                <select multiple value={(extra.stageIds ?? []).map(String)} size={5}
                  onChange={e => setExtra(x => ({ ...x, stageIds: [...e.target.selectedOptions].map(o => Number(o.value)) }))}
                  className="rounded border border-[#e4e4e0] px-1 py-0.5">
                  {board.columns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <span className="pt-1 text-[#9a9a95]">Теги</span>
                <Chips values={options.tags} on={extra.tags ?? []} onToggle={v => toggle('tags', v)} />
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
        <button onClick={refresh} disabled={loading} className="ml-auto rounded-md border border-[#e4e4e0] bg-white px-3 py-1.5 text-[12.5px] hover:bg-[#f5f5f3] disabled:opacity-50">
          {loading ? 'Загрузка…' : 'Обновить'}
        </button>
      </div>

      {err && <div className="m-4 rounded-md border border-[#f0c9c4] bg-[#fdf0ee] px-3 py-2 text-[13px] text-[#a3322a]">{err}</div>}
      {!board && !err && <div className="p-6 text-[13px] text-[#9a9a95]">Загружаю сделки из amo…</div>}

      {board && (
        <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto p-3">
          {columns.map(col => {
            const zoneKey = col.kind !== 'open' ? col.kind : col.zone ? String(col.zone) : 'none'
            return (
              <section key={col.id} className="flex w-[264px] shrink-0 flex-col rounded-md bg-[#ecece8]/60">
                <header className="px-2.5 pb-2 pt-2">
                  <div className={`mb-1.5 h-[3px] rounded ${ZONE_BAR[zoneKey]}`} title={col.zone ? `Зона ${col.zone}` : col.kind === 'open' ? 'Этап вне таблицы зон' : ''} />
                  <div className="truncate text-[12px] font-semibold uppercase tracking-wide" title={col.name}>{col.name}</div>
                  <div className="text-[11.5px] text-[#9a9a95]">
                    {col.cards.length} · {rub(columnTotal(col.cards))}{col.kind !== 'open' ? ` · за ${board.closedDays} дн.` : ''}
                  </div>
                </header>
                <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
                  {col.cards.map(c => <DealCard key={c.id} c={c} kind={col.kind} />)}
                  {col.cards.length === 0 && <div className="px-1 py-3 text-center text-[12px] text-[#9a9a95]">пусто</div>}
                </div>
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}

function Chips({ values, on, onToggle }: { values: string[]; on: string[]; onToggle: (v: string) => void }) {
  if (values.length === 0) return <span className="pt-1 text-[#9a9a95]">нет</span>
  return (
    <div className="flex max-h-[84px] flex-wrap gap-1 overflow-y-auto">
      {values.map(v => (
        <button key={v} onClick={() => onToggle(v)}
          className={`rounded px-1.5 text-[11.5px] leading-5 ${TAG_TONES[hash(v) % TAG_TONES.length]} ${on.includes(v) ? 'ring-[1.5px] ring-current' : 'opacity-60 hover:opacity-100'}`}>{v}</button>
      ))}
    </div>
  )
}

function DealCard({ c, kind }: { c: BoardCard; kind: BoardColumn['kind'] }) {
  const task =
    kind !== 'open' ? null
      : c.taskState === 'none' ? <span className="text-[#d38a12]">нет задач</span>
        : c.taskState === 'late' ? <span className="text-[#c0392b]">просрочена</span>
          : c.taskState === 'today' ? <span className="text-[#2f8a4c]">сегодня {c.taskAt ? tm(c.taskAt) : ''}</span>
            : <span className="text-[#2f8a4c]">{c.taskAt ? dt(c.taskAt) : ''}</span>
  return (
    <a href={c.url} target="_blank" rel="noreferrer"
      className="mb-1.5 grid grid-cols-[30px_1fr] gap-x-2 rounded-md border border-[#e4e4e0] bg-white px-2.5 py-2 hover:border-[#c9c9c4]">
      <span className="grid h-[30px] w-[30px] place-items-center rounded-full text-[11.5px] font-semibold text-white" style={{ background: AVA[hash(c.responsible ?? String(c.responsibleId)) % AVA.length] }} title={c.responsible ?? ''}>
        {initials(c.responsible)}
      </span>
      <span className="min-w-0">
        <span className="flex justify-between gap-1.5 text-[12px] text-[#55554f]">
          <span className="truncate">{c.contact ?? 'без контакта'}</span>
          <span className="whitespace-nowrap text-[11.5px] text-[#9a9a95]">{dt(kind === 'open' ? c.createdAt : c.closedAt ?? c.updatedAt)}</span>
        </span>
        <span className="mt-px block truncate text-[13px] text-[#1f5fbf]" title={c.name}>{c.name}</span>
        <span className="mt-px block truncate text-[12px] text-[#55554f]">{c.responsible ?? 'ответственный не найден'}{c.orderNo ? ` · № ${c.orderNo}` : ''}</span>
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
