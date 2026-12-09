'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { loadJson } from '@/lib/toast'
import { ORDER_STATE_OPTIONS, orderStateKey, periodTotals, recountShipment } from '@/lib/accounting/shipmentsView'
import type { ViewOrder, ViewShipment } from '@/lib/accounting/shipmentsView'
import { applyFilters, EMPTY_FILTERS, filtersActive, type Filters } from '@/lib/accounting/listFilter'
import { ListFilters } from '@/components/accounting/ListFilters'

// «Бухгалтерия → Отгрузки» (Б3 docs/accounting/ACCOUNTING_FLOW_ROUTE.md). Вопрос бухгалтера
// 07.12.2026: где видно, что заказ отгружен, какие позиции уехали и на какую сумму.
// Экран только читает. Неизвестная сумма пишется «неизвестно», а не 0 ₽.

type Totals = {
  shipments: number; orders: number; pieces: number; piecesKnown: boolean
  amount: number | null; ordersWithoutAmount: number
}
type Data = { from: string; to: string; shipments: ViewShipment[]; totals: Totals }

const card = 'bg-white rounded-2xl border border-[#e4e4e0] p-4'

const fmtRub = (v: number) => `${Math.round(v).toLocaleString('ru-RU')} ₽`
const fmtKg = (v: number) => `${v.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} кг`
const fmtDay = (v: string | null) =>
  v ? new Date(`${v}T00:00:00Z`).toLocaleDateString('ru-RU', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }) : '—'

function monthStart() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}
function today() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Оплата: «оплачен» только когда денег не меньше суммы заказа. Частичная подписывается суммой,
// отсутствие строки в payments — «нет», а не ноль посреди оплаченных.
function paidLabel(o: ViewOrder): { text: string; tone: string } {
  const base = o.orderTotal
  const how = o.cash ? ' · наличными' : ''
  if (o.paid == null || o.paid <= 0) return { text: 'не оплачен', tone: 'text-[#9a9a95]' }
  if (base == null) return { text: `${fmtRub(o.paid)} (сумма заказа неизвестна)${how}`, tone: 'text-amber-700' }
  if (o.paid + 1 >= base) return { text: `оплачен${how}`, tone: 'text-emerald-700' }
  return { text: `частично · ${fmtRub(o.paid)} из ${fmtRub(base)}${how}`, tone: 'text-amber-700' }
}

function OrderRow({ o }: { o: ViewOrder }) {
  const [open, setOpen] = useState(false)
  const paid = paidLabel(o)
  return (
    <div className="border-t border-[#f0f0ec] py-2.5">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <button
          onClick={() => setOpen(v => !v)}
          disabled={!o.linesKnown || o.lines.length === 0}
          className="text-[14px] font-semibold text-[#111110] disabled:cursor-default">
          {o.linesKnown && o.lines.length > 0 && <span className="text-[#9a9a95] mr-1">{open ? '▾' : '▸'}</span>}
          {o.orderNo}
        </button>
        <span className="text-[13px] text-[#6b6b66]">{o.clientName}</span>
        {o.clientOrderNo && <span className="text-[12px] text-[#9a9a95]">их № {o.clientOrderNo}</span>}
        <span className="ml-auto text-[14px] font-semibold text-[#111110] whitespace-nowrap">
          {o.amount != null ? fmtRub(o.amount) : <span className="text-[13px] font-normal text-[#9a9a95]">сумма неизвестна</span>}
        </span>
      </div>

      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[12px]">
        <span className="text-[#6b6b66]">
          {o.linesKnown ? `${o.lines.length} поз. · ${o.pieces} шт.` : 'заказ уехал целиком, позиции в рейсе не заводились'}
          {o.weightKg != null ? ` · ${fmtKg(o.weightKg)}` : ''}
        </span>
        <span className="text-[#6b6b66]">
          Счёт: {o.invoiceNo ? <b className="text-[#111110]">№ {o.invoiceNo}</b> : <span className="text-[#9a9a95]">нет</span>}
          {o.invoiceNo && o.invoiceDate ? ` от ${fmtDay(o.invoiceDate.slice(0, 10))}` : ''}
        </span>
        <span className={paid.tone}>Оплата: {paid.text}</span>
        {o.claim && (o.paid == null || o.paid <= 0) && (
          <span className="text-[#9a9a95]">
            Клиент говорит: платёжка № {o.claim.no}{o.claim.date ? ` от ${fmtDay(o.claim.date)}` : ''} — в выписке ещё нет
          </span>
        )}
        <span className="text-[#6b6b66]">
          УПД: {o.upd
            ? <b className="text-[#111110]">№ {o.upd.number} от {fmtDay(o.upd.date)}</b>
            : o.cash
              ? <span className="text-[#9a9a95]">не нужен — наличные</span>
              : <span className="text-[#9a9a95]">не выписан</span>}
        </span>
      </div>

      {open && o.lines.length > 0 && (
        <ul className="mt-2 ml-4 space-y-0.5">
          {o.lines.map((l, i) => (
            <li key={i} className="text-[12px] text-[#6b6b66] flex gap-2">
              <span className="flex-1">{l.label}</span>
              <span className="whitespace-nowrap">{l.qty} шт.</span>
              {l.weightKg != null && <span className="whitespace-nowrap w-[72px] text-right">{fmtKg(l.weightKg)}</span>}
              <span className="whitespace-nowrap w-[88px] text-right text-[#111110]">
                {l.amount != null ? fmtRub(l.amount) : '—'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default function ShipmentsClient() {
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(today())
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS)

  useEffect(() => {
    let alive = true
    loadJson<Data>(`/api/accounting/shipments?from=${from}&to=${to}`).then(r => {
      if (!alive) return
      if (r.error || !r.data) setError(r.error ?? 'Отгрузки не загрузились')
      else { setData(r.data); setError(null) }
    })
    return () => { alive = false }
  }, [from, to, reload])
  const load = () => { setError(null); setReload(n => n + 1) }
  // Пока не пришёл ответ за выбранный период, старый список под новым заголовком не показываем.
  const loading = !error && (data?.from !== from || data?.to !== to)

  // Фильтр работает по заказам внутри отгрузок: отгрузка остаётся, если в ней остался
  // хотя бы один заказ, а её шапка и итог периода пересчитываются по видимому.
  const active = filtersActive(filters)
  const shipments = (data?.shipments ?? []).map(s => {
    const r = applyFilters(s.orders, filters, o => ({
      text: [o.orderNo, o.clientName, o.clientOrderNo, o.invoiceNo, o.upd ? `УПД ${o.upd.number}` : null, o.claim?.no ?? null],
      amount: o.amount,
      status: orderStateKey(o),
      date: s.date,
    }))
    return { ship: recountShipment(s, r.rows), unknown: r.unknown }
  }).filter(x => x.ship.orders.length > 0 || x.unknown > 0)
  const visible = shipments.map(x => x.ship).filter(s => s.orders.length > 0)
  const hiddenUnknown = shipments.reduce((n, x) => n + x.unknown, 0)
  const ordersTotal = (data?.shipments ?? []).reduce((n, s) => n + s.ordersCount, 0)
  const ordersShown = visible.reduce((n, s) => n + s.ordersCount, 0)

  const t = active ? periodTotals(visible) : data?.totals
  return (
    <div className="min-h-screen bg-[#f5f5f3] pb-16">
      <div className="bg-white border-b border-[#e4e4e0] px-4 py-5">
        <div className="max-w-[960px] mx-auto">
          <Link href="/accounting" className="text-[12px] text-[#9a9a95] hover:text-[#111110]">‹ Бухгалтерия</Link>
          <h1 className="text-[20px] font-bold text-[#111110] tracking-tight mt-1">Отгрузки</h1>
          <p className="text-[13px] text-[#6b6b66] mt-0.5">
            Что уехало за период: отгрузка → заказы → позиции → сумма, и по каждому заказу счёт, оплата и УПД.
          </p>
        </div>
      </div>

      <div className="max-w-[960px] mx-auto px-4 pt-4 space-y-4">
        <section className={card}>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[12px] text-[#9a9a95]">С</label>
              <input type="date" value={from} onChange={e => setFrom(e.target.value)}
                className="mt-0.5 px-2.5 py-1.5 rounded-lg border border-[#e4e4e0] text-[13px]" />
            </div>
            <div>
              <label className="block text-[12px] text-[#9a9a95]">По</label>
              <input type="date" value={to} onChange={e => setTo(e.target.value)}
                className="mt-0.5 px-2.5 py-1.5 rounded-lg border border-[#e4e4e0] text-[13px]" />
            </div>
            {/* Пока ответ за новый период не пришёл, итог прошлого не показываем:
                иначе в шапке одна цифра, а в списке другая. */}
            {t && !loading && (
              <div className="ml-auto text-right">
                <div className="text-[13px] text-[#6b6b66]">
                  {t.shipments} отгр. · {t.orders} зак.{t.piecesKnown ? ` · ${t.pieces} шт.` : ''}
                </div>
                <div className="text-[18px] font-bold text-[#111110]">
                  {t.amount != null ? fmtRub(t.amount) : 'сумма неизвестна'}
                </div>
                {t.ordersWithoutAmount > 0 && (
                  <div className="text-[12px] text-amber-700">
                    без суммы: {t.ordersWithoutAmount} зак. — в итог не вошли
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {!loading && data && (
          <ListFilters value={filters} onChange={setFilters} statuses={ORDER_STATE_OPTIONS} dates={false}
            placeholder="Клиент, № заказа, № счёта, № УПД"
            shown={ordersShown} total={ordersTotal} unknown={hiddenUnknown} unknownLabel="сумма отгрузки неизвестна" />
        )}

        {error && (
          <div className="px-4 py-3 rounded-xl border border-red-200 bg-red-50 text-[13px] text-red-700">
            {error} <button onClick={load} className="underline ml-1">Повторить</button>
          </div>
        )}

        {loading && !data && <div className="text-[13px] text-[#9a9a95] px-1">Загружаю…</div>}

        {data && !loading && visible.length === 0 && data.shipments.length > 0 && !error && (
          <div className={card}>
            <p className="text-[13px] text-[#6b6b66]">
              Под фильтр не подошёл ни один заказ. Уберите часть условий или нажмите «Сбросить».
            </p>
          </div>
        )}

        {data && !loading && data.shipments.length === 0 && !error && (
          <div className={card}>
            <p className="text-[13px] text-[#6b6b66]">
              За этот период отправленных отгрузок нет. Отгрузки собираются в цехе —
              Шовер Гласс и рейсы в Воронеж; остальным клиентам отгрузку пока не заводят,
              и здесь их не будет.
            </p>
          </div>
        )}

        {!loading && visible.map(s => (
          <section key={s.id} className={card}>
            <div className="flex flex-wrap items-baseline gap-x-2">
              <h2 className="text-[15px] font-semibold text-[#111110]">{fmtDay(s.date)}</h2>
              <span className="text-[13px] text-[#6b6b66]">{s.title}</span>
              <span className="ml-auto text-[15px] font-semibold text-[#111110]">
                {s.amount != null ? fmtRub(s.amount) : <span className="text-[13px] font-normal text-[#9a9a95]">сумма неизвестна</span>}
              </span>
            </div>
            <div className="text-[12px] text-[#9a9a95] mt-0.5">
              {s.ordersCount} зак.{s.piecesKnown ? ` · ${s.pieces} шт.` : ''}{s.weightKg != null ? ` · ${fmtKg(s.weightKg)}` : ''}
              {s.ordersWithoutAmount > 0 ? ` · без суммы: ${s.ordersWithoutAmount} зак.` : ''}
            </div>
            <div className="mt-2">
              {s.orders.map(o => <OrderRow key={o.orderId} o={o} />)}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
