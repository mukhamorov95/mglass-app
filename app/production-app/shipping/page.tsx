'use client'

// Отгрузка — отдельный экран, а не продолжение маршрута цеха.
//
// Упаковано не значит отгружено: заказ лежит на складе, пока за ним не приедут,
// иногда днями. С июля отметку «Отгружен» перестали ставить вовсе — вместе со
// всеми ручными этапами на карточке заказа, когда производство переехало в своё
// приложение. К 01.09 накопилось 134 заказа, где цех закрыл всё, а факт отъезда
// нигде не записан.
//
// Отмечать может любой из цеха и менеджер: чаще это Никита, но подходит тот, кто
// оказался у машины. Один ответственный — верный способ снова получить ноль отметок.

import Link from 'next/link'
import { SERVICE_DISPATCH_PATH } from '@/lib/serviceDispatch/model'
import { useCallback, useEffect, useMemo, useState } from 'react'
import ProductionTabs from '@/components/ProductionTabs'
import { createClient } from '@/lib/supabase-browser'
import { mskDateTime, mskDayKey, mskDayShort } from '@/lib/time'
import { isReadyToShip, sortByWaiting, daysWaiting, matchesQuery, type ShipRow } from '@/lib/production/shipping'
import { packedOn, shippedOn, unpackedPieces, stageDayKey } from '@/lib/production/dayLists'
import DayReport from './DayReport'
import { readPaged, readIn, errorText } from '@/lib/production/paged'
import { toast, responseError, NETWORK_ERROR } from '@/lib/toast'
import OrderLookup from '@/components/OrderLookup'

const PROD_SINCE = '2026-07-01'

type OrderRow = { id: number; custom_number: string | null; client_name: string | null; notes: unknown }

function parseNotes(n: unknown): Record<string, unknown> {
  if (!n) return {}
  if (typeof n === 'object') return n as Record<string, unknown>
  try { return JSON.parse(String(n)) as Record<string, unknown> } catch { return {} }
}

export default function ShippingPage() {
  const sb = createClient()
  const [rows, setRows]       = useState<ShipRow[]>([])
  const [loading, setLoading] = useState(true)
  const [q, setQ]             = useState('')
  const [busy, setBusy]       = useState<number | null>(null)
  const [justShipped, setJustShipped] = useState<Map<number, string>>(new Map())
  const [now, setNow]         = useState<Date | null>(null)
  const [remaining, setRemaining] = useState<Map<number, number | null>>(new Map())
  const [today, setToday]     = useState('')
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      // Заказы — страницами: .limit(2000) потолок PostgREST в 1000 строк не поднимает.
      const orders = await readPaged<OrderRow>((from, to) => sb.from('b2b_orders')
        .select('id,custom_number,client_name,notes').gte('created_at', PROD_SINCE)
        .order('id').range(from, to))

      // Задачи — только по заказам, для которых они что-то значат: ещё не уехавшим (по ним
      // считается «цех закрыт») и уехавшим сегодня (остаток упаковки в вечернем отчёте).
      // Раньше читалась вся таблица задач — 6600+ строк, обрезанных на первой тысяче, — и
      // готовность новых заказов считалась по неполным данным.
      const dayKey = mskDayKey()
      const needTasks = orders.filter(o => {
        const v = (parseNotes(o.notes).stages as Record<string, unknown> | undefined)?.shipped
        const shipped = v === true || (typeof v === 'string' && v.trim() !== '')
        return !shipped || stageDayKey(v) === dayKey
      }).map(o => o.id)
      const taskRows = await readIn<{ order_id: number; status: string; station: string; item_index: number }, number>(
        needTasks, (part, from, to) => sb.from('production_tasks')
          .select('id,order_id,status,station,item_index').in('order_id', part).order('id').range(from, to))

      const agg = new Map<number, { total: number; done: number }>()
      for (const t of taskRows) {
        const a = agg.get(t.order_id) ?? { total: 0, done: 0 }
        a.total++
        if (t.status === 'done') a.done++
        agg.set(t.order_id, a)
      }

      const list: ShipRow[] = orders.map(o => {
        const n = parseNotes(o.notes)
        const stages = (n.stages ?? {}) as Record<string, string | null>
        const a = agg.get(o.id) ?? { total: 0, done: 0 }
        return {
          id:         o.id,
          number:     o.custom_number?.trim() || `00${o.id}`,
          client:     o.client_name ?? '—',
          packagedAt: stages.packaged ?? null,
          shippedAt:  stages.shipped ?? null,
          tasksTotal: a.total,
          tasksDone:  a.done,
        }
      })
      setRows(list)

      // Остаток по упаковке считаем только для сегодняшнего списка: тянуть items
      // всех заказов ради десятка строк вечернего отчёта незачем.
      const packed  = packedOn(list, dayKey)
      const ids     = packed.map(r => r.id)
      const rem     = new Map<number, number | null>()
      if (ids.length) {
        const { data: itemRows, error } = await sb.from('b2b_orders').select('id,items').in('id', ids)
        if (error) throw new Error(error.message)
        const qtyByOrder = new Map<number, Map<number, number>>()
        for (const r of (itemRows ?? []) as { id: number; items: unknown }[]) {
          const m = new Map<number, number>()
          if (Array.isArray(r.items)) {
            r.items.forEach((it, i) => m.set(i, Math.max(1, Number((it as { quantity?: number })?.quantity) || 1)))
          }
          qtyByOrder.set(r.id, m)
        }
        const byOrder = new Map<number, typeof taskRows>()
        for (const t of taskRows) {
          if (!ids.includes(t.order_id)) continue
          byOrder.set(t.order_id, [...(byOrder.get(t.order_id) ?? []), t])
        }
        for (const id of ids) rem.set(id, unpackedPieces(byOrder.get(id) ?? [], qtyByOrder.get(id) ?? new Map()))
      }
      setRemaining(rem)
      setToday(dayKey)
      setLoadError(null)
    } catch (e) {
      setLoadError(errorText(e))
    } finally {
      setLoading(false)
    }
  }, [sb])

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setNow(new Date()); void load() }, [load])

  async function ship(id: number, undo = false) {
    setBusy(id)
    const res = await fetch('/api/production/ship', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_id: id, undo }),
    }).catch(() => null)
    if (res?.ok) {
      const j = await res.json().catch(() => ({}))
      setRows(prev => prev.map(r => (r.id === id ? { ...r, shippedAt: undo ? null : (j.shipped_at ?? new Date().toISOString()) } : r)))
      setJustShipped(prev => {
        const m = new Map(prev)
        if (undo) m.delete(id); else m.set(id, j.by ?? '')
        return m
      })
    } else {
      // Отметка не записалась — заказ остаётся «ждёт отгрузки», а человек знает почему.
      toast.error(undo ? 'Отгрузка не отменена' : 'Отгрузка не отмечена', { detail: res ? await responseError(res) : NETWORK_ERROR })
    }
    setBusy(null)
  }

  // Два списка за сегодня — для вечернего отчёта в группу «Заказ в работу».
  // Строим по факту отметки за день, а не по тому, кто её поставил: отгружает
  // тот, кто оказался у машины, и списку это безразлично.
  const packedToday = useMemo(
    () => packedOn(rows, today).map(r => ({ id: r.id, number: r.number, client: r.client, remaining: remaining.get(r.id) ?? null })),
    [rows, today, remaining])
  const shippedToday = useMemo(
    () => shippedOn(rows, today).map(r => ({ id: r.id, number: r.number, client: r.client })),
    [rows, today])

  const ready    = useMemo(() => sortByWaiting(rows.filter(isReadyToShip).filter(r => matchesQuery(r, q))), [rows, q])
  const searched = useMemo(() => (q.trim() ? rows.filter(r => matchesQuery(r, q)) : []), [rows, q])
  const shippedFound = useMemo(() => searched.filter(r => r.shippedAt), [searched])

  return (
    <div className="min-h-screen bg-[#f8f8f7]">
      <div className="sticky top-0 z-20 bg-[#f8f8f7] border-b border-[#e4e4e0] px-4 pt-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-[20px] font-bold text-[#111110] tracking-tight">Отгрузка</h1>
            <p className="text-[13px] text-[#9a9a95] mt-0.5">
              {loading ? 'Загрузка…' : `${ready.length} ждут отгрузки`}
            </p>
            <Link href={SERVICE_DISPATCH_PATH} className="mt-1 inline-flex min-h-9 items-center text-[13px] text-[#005bbb] underline" prefetch={false}>
              Сервисные отгрузки
            </Link>
          </div>
          <div className="relative flex-shrink-0">
            <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Номер заказа или клиент"
              className={`border border-[#e4e4e0] rounded-lg pl-3 ${q ? 'pr-9' : 'pr-3'} py-2 text-[13px] bg-white w-56 outline-none focus:border-[#111110] [&::-webkit-search-cancel-button]:hidden`} />
            {q && (
              <button onClick={() => setQ('')} aria-label="Очистить поиск"
                className="absolute right-0 top-0 h-full w-9 flex items-center justify-center text-[#9a9a95] hover:text-[#111110] text-[16px] leading-none">×</button>
            )}
          </div>
        </div>
        <ProductionTabs />
      </div>

      <div className="px-4 py-4 max-w-3xl">
        {q.trim() && !loading && searched.length === 0 && <div className="mb-4"><OrderLookup query={q} linkBase="/production-app/orders" /></div>}
        {loadError && (
          <div className="bg-red-50 rounded-xl border border-red-200 p-4 mb-4 text-center">
            <p className="text-[14px] font-semibold text-red-800">Не загрузилось: {loadError}</p>
            <button onClick={() => void load()} className="mt-3 px-5 py-3 rounded-lg bg-[#111110] text-white text-[14px] font-semibold">Повторить</button>
          </div>
        )}

        {!loading && (packedToday.length > 0 || shippedToday.length > 0) && (
          <div className="space-y-2 mb-4">
            <DayReport title="📦 Упаковано сегодня" rows={packedToday} />
            <DayReport
              title="🚚 Отгружено сегодня"
              rows={shippedToday}
              hint={shippedToday.length > 0
                ? 'Остаток в скобках здесь не считается: отметка «Отгружен» стоит на заказе целиком, частичной отгрузки система не хранит. Если уехала часть — допишите руками.'
                : undefined}
            />
          </div>
        )}

        {!loading && ready.length === 0 && !q && (
          <div className="bg-white rounded-xl border border-[#e4e4e0] p-6 text-center text-[13px] text-[#9a9a95]">
            Готовых к отгрузке нет.
          </div>
        )}

        <div className="space-y-2">
          {ready.map(r => {
            const d = now ? daysWaiting(r, now) : null
            const long = d != null && d >= 7
            return (
              <div key={r.id} className={`bg-white rounded-xl border px-4 py-3 ${long ? 'border-amber-300' : 'border-[#e4e4e0]'}`}>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <p className="text-[15px] font-bold font-mono text-[#111110]">{r.number}</p>
                    <p className="text-[13px] text-[#6b6b66] truncate">{r.client}</p>
                    <p className={`text-[11px] mt-0.5 ${long ? 'text-amber-700 font-medium' : 'text-[#9a9a95]'}`}>
                      {r.packagedAt
                        ? `упакован ${mskDayShort(r.packagedAt)}${d != null ? ` · лежит ${d} дн.` : ''}`
                        : `цех закрыт${r.tasksTotal ? ` · ${r.tasksDone} из ${r.tasksTotal} задач` : ''}`}
                    </p>
                  </div>
                  <button onClick={() => ship(r.id)} disabled={busy === r.id}
                    className="px-4 py-2.5 rounded-lg bg-emerald-600 text-white text-[13px] font-semibold hover:opacity-90 disabled:opacity-40 flex-shrink-0">
                    {busy === r.id ? '…' : '🚚 Отгрузили'}
                  </button>
                </div>
              </div>
            )
          })}
        </div>

        {/* Найденный по поиску, но уже отгруженный: чтобы человек видел, что заказ
            уехал и когда, а не искал его в пустоте и не жал отметку второй раз. */}
        {shippedFound.length > 0 && (
          <div className="mt-6">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-[#9a9a95] mb-2">Уже отгружены</p>
            <div className="space-y-2">
              {shippedFound.map(r => (
                <div key={r.id} className="bg-white rounded-xl border border-[#eceff1] px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <p className="text-[14px] font-bold font-mono text-[#6b6b66]">{r.number}</p>
                    <p className="text-[12px] text-[#9a9a95] truncate">{r.client}</p>
                    <p className="text-[11px] text-emerald-700 mt-0.5">
                      отгружен {r.shippedAt ? mskDateTime(r.shippedAt) : ''}
                      {justShipped.get(r.id) ? ` · ${justShipped.get(r.id)}` : ''}
                    </p>
                  </div>
                  <button onClick={() => ship(r.id, true)} disabled={busy === r.id}
                    title="Отметили по ошибке — вернуть в список"
                    className="px-3 py-2 rounded-lg border border-[#e4e4e0] text-[#6b6b66] text-[12px] hover:border-[#111110] flex-shrink-0">
                    {busy === r.id ? '…' : 'Вернуть'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
