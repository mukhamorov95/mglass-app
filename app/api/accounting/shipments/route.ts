import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/apiAuth'
import { createServiceClient } from '@/lib/supabase-service'
import { mskDayKey } from '@/lib/time'
import { UPD_ACCOUNTING_ROLES, missingSchema } from '@/lib/b2b/updRegistry'
import { paidByOrder, type InvoiceRow, type PaymentRow } from '@/lib/b2b/orderPayments'
import { isCashPayment } from '@/lib/b2b/paidBy'
import {
  buildShipmentsView, periodTotals,
  type ShipHead, type ShipInvoice, type ShipItem, type ShipOrderLink, type ShipOrderRow, type ShipUpd,
} from '@/lib/accounting/shipmentsView'

// «Бухгалтерия → Отгрузки» (Б3 docs/accounting/ACCOUNTING_FLOW_ROUTE.md). Только чтение:
// отгрузка → заказы → позиции → сумма → счёт → оплачено → УПД.
// Аудитория — та же, что у реестра УПД (UPD_ACCOUNTING_ROLES: admin, ceo, cfo, accountant).
// Закупщик сюда не ходит: раздел бухгалтерии открыт ему только ради заявок на оплату, а
// здесь суммы продаж по всем клиентам.
// Таблицы отгрузок закрыты политиками, поэтому чтение — service-role, после гейта выше.

const DAY = /^\d{4}-\d{2}-\d{2}$/

function monthBounds(today: string) {
  const [y, m] = today.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { from: `${today.slice(0, 7)}-01`, to: `${today.slice(0, 7)}-${String(last).padStart(2, '0')}` }
}

export async function GET(req: NextRequest) {
  const guard = await requireRole(UPD_ACCOUNTING_ROLES)
  if (guard instanceof NextResponse) return guard

  const sp = req.nextUrl.searchParams
  const def = monthBounds(mskDayKey())
  const from = sp.get('from') ?? def.from
  const to = sp.get('to') ?? def.to
  if (!DAY.test(from) || !DAY.test(to) || from > to) {
    return NextResponse.json({ error: 'Период: from и to в формате ГГГГ-ММ-ДД' }, { status: 400 })
  }

  const svc = createServiceClient()

  const { data: headRows, error: headErr } = await svc
    .from('delivery_shipments')
    .select('id, region, title, ship_date, shipped_at, status')
    .eq('status', 'shipped')
    .gte('ship_date', from).lte('ship_date', to)
    .order('ship_date', { ascending: false })
  if (headErr) return NextResponse.json({ error: `Отгрузки: ${headErr.message}` }, { status: 500 })
  const heads = (headRows ?? []) as ShipHead[]
  if (!heads.length) {
    return NextResponse.json({ from, to, shipments: [], totals: periodTotals([]) })
  }
  const shipmentIds = heads.map(h => h.id)

  const [itemsRes, linksRes] = await Promise.all([
    svc.from('delivery_shipment_items')
      .select('shipment_id, order_id, line_key, qty, label, weight_kg, amount')
      .in('shipment_id', shipmentIds),
    svc.from('delivery_shipment_orders')
      .select('shipment_id, order_id')
      .in('shipment_id', shipmentIds),
  ])
  if (itemsRes.error) return NextResponse.json({ error: `Позиции отгрузок: ${itemsRes.error.message}` }, { status: 500 })
  if (linksRes.error) return NextResponse.json({ error: `Заказы рейсов: ${linksRes.error.message}` }, { status: 500 })
  const items = (itemsRes.data ?? []) as ShipItem[]
  const links = (linksRes.data ?? []) as ShipOrderLink[]

  const orderIds = [...new Set([...items.map(i => Number(i.order_id)), ...links.map(l => Number(l.order_id))])]
  if (!orderIds.length) {
    const view = buildShipmentsView({ heads, items, links, orders: [], invoices: [], upds: [], paid: new Map() })
    return NextResponse.json({ from, to, shipments: view, totals: periodTotals(view) })
  }

  const { data: orderRows, error: orderErr } = await svc
    .from('b2b_orders')
    .select('id, custom_number, client_name, client_order_number, total_sale_inc_vat, total_after_discount')
    .in('id', orderIds)
  if (orderErr) return NextResponse.json({ error: `Заказы: ${orderErr.message}` }, { status: 500 })
  const orders = (orderRows ?? []) as ShipOrderRow[]

  const { data: invRows, error: invErr } = await svc
    .from('invoices')
    .select('id, invoice_no, issued_at, order_ids, amount, payment_doc_no, payment_doc_date')
    .overlaps('order_ids', orderIds)
  if (invErr) return NextResponse.json({ error: `Счета: ${invErr.message}` }, { status: 500 })
  const invoices = (invRows ?? []) as ShipInvoice[]

  // Оплата — одной раскладкой из lib/b2b/orderPayments: своей арифметики здесь нет.
  const invoiceIds = invoices.map(i => i.id)
  const [payByOrder, payByInvoice] = await Promise.all([
    svc.from('payments').select('amount, b2b_order_id, invoice_id, voided_at, method').in('b2b_order_id', orderIds),
    invoiceIds.length
      ? svc.from('payments').select('amount, b2b_order_id, invoice_id, voided_at, method').in('invoice_id', invoiceIds)
      : Promise.resolve({ data: [], error: null } as { data: unknown[]; error: null }),
  ])
  if (payByOrder.error) return NextResponse.json({ error: `Оплаты: ${payByOrder.error.message}` }, { status: 500 })
  if (payByInvoice.error) return NextResponse.json({ error: `Оплаты по счетам: ${payByInvoice.error.message}` }, { status: 500 })
  const seen = new Set<string>()
  const payments: (PaymentRow & { method?: string | null })[] = []
  for (const p of [...(payByOrder.data ?? []), ...(payByInvoice.data ?? [])] as (PaymentRow & { method?: string | null })[]) {
    const key = `${p.b2b_order_id ?? ''}|${p.invoice_id ?? ''}|${p.amount}|${p.voided_at ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    payments.push(p)
  }
  // Наличные: по такой оплате УПД не выписывается (решение владельца 07.12). Платёж по
  // сводному счёту помечает все его заказы — отдельной наличной доли у счёта не бывает.
  const cashOrders = new Set<number>()
  for (const p of payments) {
    if (p.voided_at || !isCashPayment(p)) continue
    if (p.b2b_order_id != null) { cashOrders.add(Number(p.b2b_order_id)); continue }
    const inv = invoices.find(i => i.id === Number(p.invoice_id))
    for (const id of (inv?.order_ids ?? []).map(Number)) cashOrders.add(id)
  }
  // Доли при раскладке объединённого счёта — тоже по сумме после скидки.
  const orderTotals = new Map(orders.map(o => [o.id, Number(o.total_after_discount ?? o.total_sale_inc_vat) || 0]))
  const paid = paidByOrder(payments, invoices as unknown as InvoiceRow[], orderTotals)

  // Реестр УПД мог быть ещё не создан в базе — тогда колонка «УПД» просто пустая.
  const updRes = await svc.from('upd_registry').select('b2b_order_id, number, year, doc_date').in('b2b_order_id', orderIds)
  if (updRes.error && !missingSchema(updRes.error)) {
    return NextResponse.json({ error: `Реестр УПД: ${updRes.error.message}` }, { status: 500 })
  }
  const upds = (updRes.data ?? []) as ShipUpd[]

  const view = buildShipmentsView({ heads, items, links, orders, invoices, upds, paid, cashOrders })
  return NextResponse.json({ from, to, shipments: view, totals: periodTotals(view) })
}
