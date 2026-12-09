// «Бухгалтерия → Отгрузки» (этап Б3 docs/accounting/ACCOUNTING_FLOW_ROUTE.md). Вопрос
// бухгалтера 07.12.2026: в каком разделе видно, что заказ отгружен, какие позиции уехали и
// на какую сумму. Сборка чистая — данные читает маршрут, здесь только раскладка.
//
// Две формы отгрузки, и они честно разные:
//   • Шовер Гласс — позиции заводятся поштучно (delivery_shipment_items): уехать может часть
//     заказа, сумма отгрузки = сумма строк.
//   • Воронеж — в рейс кладут заказ целиком (delivery_shipment_orders), позиций нет вовсе.
//     Тогда сумма берётся из заказа, а `linesKnown: false` говорит экрану не рисовать
//     пустой список позиций и не выдавать неизвестное за ноль.

export type ShipHead = {
  id: number
  region: string | null
  title: string | null
  ship_date: string | null
  shipped_at: string | null
  status: string
}

export type ShipItem = {
  shipment_id: number
  order_id: number
  line_key: string | null
  qty: number | null
  label: string | null
  weight_kg: number | null
  amount: number | null
}

export type ShipOrderLink = { shipment_id: number; order_id: number }

export type ShipOrderRow = {
  id: number
  custom_number: string | null
  client_name: string | null
  client_order_number: string | null
  total_sale_inc_vat: number | string | null
  /** Сумма к оплате: прайс минус скидка клиента. У партнёров она и стоит в счёте. */
  total_after_discount: number | string | null
}

export type ShipInvoice = {
  id: number
  invoice_no: string | null
  issued_at: string | null
  order_ids: (number | string)[] | null
  amount: number | null
  /** Б4: реквизиты платёжки со слов клиента (кабинет). Деньги ставит выписка. */
  payment_doc_no?: string | null
  payment_doc_date?: string | null
}

export type ShipUpd = { b2b_order_id: number; number: number; year: number; doc_date: string }

export type ViewLine = { label: string; qty: number; weightKg: number | null; amount: number | null }

export type ViewOrder = {
  orderId: number
  orderNo: string
  clientName: string
  clientOrderNo: string | null
  /** false — позиций в отгрузке не заводили (рейс берёт заказ целиком). */
  linesKnown: boolean
  lines: ViewLine[]
  pieces: number
  weightKg: number | null
  /** Сумма отгруженного. null — неизвестна (нет ни строк с суммой, ни суммы заказа). */
  amount: number | null
  /** Сумма заказа к оплате (после скидки) — с ней сравнивается оплата. */
  orderTotal: number | null
  invoiceNo: string | null
  invoiceDate: string | null
  /** Оплачено по заказу на сегодня (из payments, через lib/b2b/orderPayments). */
  paid: number | null
  /** Оплата пришла наличными — денег на расчётном счёте нет, УПД по ней не выписывается. */
  cash: boolean
  upd: { number: number; year: number; date: string } | null
  /** Б4: платёжка со слов клиента по счёту заказа. Показывается, пока оплата не пришла. */
  claim: { no: string; date: string | null } | null
}

export type ViewShipment = {
  id: number
  date: string | null
  title: string
  region: string
  orders: ViewOrder[]
  ordersCount: number
  pieces: number
  weightKg: number | null
  /** Сумма отгрузки; null — если ни у одного заказа суммы нет. */
  amount: number | null
  /** Сколько заказов ушло без суммы — экран подписывает итог «неполный». */
  ordersWithoutAmount: number
  /** false — ни у одного заказа отгрузки позиций нет, штуки неизвестны (а не ноль). */
  piecesKnown: boolean
}

// Number(null) и Number('') дают 0 — неизвестное превратилось бы в «0 ₽» на экране
// бухгалтера (наблюдение 0429). Поэтому пустое значение здесь остаётся null.
const num = (v: unknown): number | null => {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

export const orderNoOf = (o: { custom_number: string | null; id: number }) =>
  o.custom_number?.trim() || String(o.id).padStart(5, '0')

export const shipmentTitle = (h: ShipHead) =>
  h.title?.trim() || (h.region === 'shower_glass' ? 'Шовер Гласс' : `Отгрузка ${h.id}`)

/** Счёт заказа для экрана: первичный (где заказ один), иначе самый ранний из его счетов. */
export function invoiceOfOrder(orderId: number, invoices: ShipInvoice[]): ShipInvoice | null {
  const mine = invoices.filter(inv =>
    (inv.order_ids ?? []).map(Number).includes(orderId) && (inv.invoice_no ?? '').trim() !== '')
  if (!mine.length) return null
  const byDate = (a: ShipInvoice, b: ShipInvoice) =>
    (a.issued_at ?? '').localeCompare(b.issued_at ?? '') || a.id - b.id
  const single = mine.filter(inv => (inv.order_ids ?? []).length === 1).sort(byDate)
  return (single.length ? single : [...mine].sort(byDate))[0]
}

export function buildShipmentsView(input: {
  heads: ShipHead[]
  items: ShipItem[]
  links: ShipOrderLink[]
  orders: ShipOrderRow[]
  invoices: ShipInvoice[]
  upds: ShipUpd[]
  paid: Map<number, number>
  /** Заказы, по которым есть живой платёж наличными (payments.method = «Наличные»). */
  cashOrders?: Set<number>
}): ViewShipment[] {
  const { heads, items, links, orders, invoices, upds, paid } = input
  const cashOrders = input.cashOrders ?? new Set<number>()
  const orderById = new Map(orders.map(o => [o.id, o]))
  const updByOrder = new Map(upds.map(u => [Number(u.b2b_order_id), u]))

  const itemsByShipment = new Map<number, ShipItem[]>()
  for (const it of items) {
    const list = itemsByShipment.get(Number(it.shipment_id))
    if (list) list.push(it); else itemsByShipment.set(Number(it.shipment_id), [it])
  }
  const linksByShipment = new Map<number, number[]>()
  for (const l of links) {
    const list = linksByShipment.get(Number(l.shipment_id))
    if (list) list.push(Number(l.order_id)); else linksByShipment.set(Number(l.shipment_id), [Number(l.order_id)])
  }

  const out: ViewShipment[] = []
  for (const h of heads) {
    const rows = itemsByShipment.get(h.id) ?? []
    const byOrder = new Map<number, ShipItem[]>()
    for (const r of rows) {
      const id = Number(r.order_id)
      const list = byOrder.get(id)
      if (list) list.push(r); else byOrder.set(id, [r])
    }
    // Рейс без позиций: заказы привязаны целиком.
    const wholeOrders = byOrder.size === 0 ? [...new Set(linksByShipment.get(h.id) ?? [])] : []

    const viewOrders: ViewOrder[] = []
    const pushOrder = (orderId: number, lines: ShipItem[] | null) => {
      const o = orderById.get(orderId)
      if (!o) return
      const inv = invoiceOfOrder(orderId, invoices)
      const upd = updByOrder.get(orderId) ?? null
      // Сравнивать оплату с прайсовой суммой нельзя: у партнёров скидка, и счёт выставлен
      // на сумму после неё — иначе каждый оплаченный заказ подписывался бы «частично»
      // (поймано на проде 07.12: 10 071 ₽ оплаты против 11 190 ₽ прайса у 05858).
      const orderTotal = num(o.total_after_discount) ?? num(o.total_sale_inc_vat)
      const viewLines: ViewLine[] = (lines ?? []).map(l => ({
        label: (l.label ?? '').trim() || 'Позиция',
        qty: num(l.qty) ?? 0,
        weightKg: num(l.weight_kg),
        amount: num(l.amount),
      }))
      const sumOf = (pick: (l: ViewLine) => number | null) => {
        const vals = viewLines.map(pick).filter((v): v is number => v != null)
        return vals.length ? vals.reduce((s, v) => s + v, 0) : null
      }
      const linesKnown = lines != null
      viewOrders.push({
        orderId,
        orderNo: orderNoOf(o),
        clientName: (o.client_name ?? '').trim() || '—',
        clientOrderNo: o.client_order_number?.trim() || null,
        linesKnown,
        lines: viewLines,
        pieces: viewLines.reduce((s, l) => s + l.qty, 0),
        weightKg: linesKnown ? sumOf(l => l.weightKg) : null,
        amount: linesKnown ? sumOf(l => l.amount) : orderTotal,
        orderTotal,
        invoiceNo: inv?.invoice_no?.trim() ?? null,
        claim: (inv?.payment_doc_no ?? '').trim()
          ? { no: (inv!.payment_doc_no as string).trim(), date: inv!.payment_doc_date ?? null } : null,
        invoiceDate: inv?.issued_at ?? null,
        paid: paid.has(orderId) ? Math.round((paid.get(orderId) as number) * 100) / 100 : null,
        cash: cashOrders.has(orderId),
        upd: upd ? { number: upd.number, year: upd.year, date: upd.doc_date } : null,
      })
    }

    for (const [orderId, lines] of byOrder) pushOrder(orderId, lines)
    for (const orderId of wholeOrders) pushOrder(orderId, null)
    viewOrders.sort((a, b) => a.orderNo.localeCompare(b.orderNo, 'ru', { numeric: true }))

    const withAmount = viewOrders.filter(o => o.amount != null)
    const weights = viewOrders.map(o => o.weightKg).filter((v): v is number => v != null)
    out.push({
      id: h.id,
      date: h.ship_date ?? (h.shipped_at ? h.shipped_at.slice(0, 10) : null),
      title: shipmentTitle(h),
      region: h.region ?? '—',
      orders: viewOrders,
      ordersCount: viewOrders.length,
      pieces: viewOrders.reduce((s, o) => s + o.pieces, 0),
      piecesKnown: viewOrders.some(o => o.linesKnown),
      weightKg: weights.length ? Math.round(weights.reduce((s, v) => s + v, 0) * 10) / 10 : null,
      amount: withAmount.length ? Math.round(withAmount.reduce((s, o) => s + (o.amount as number), 0) * 100) / 100 : null,
      ordersWithoutAmount: viewOrders.length - withAmount.length,
    })
  }

  out.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.id - a.id)
  return out
}

/** Итог периода для шапки экрана. Неизвестные суммы не считаются нулём, а пересчитываются. */
export function periodTotals(shipments: ViewShipment[]) {
  const amounts = shipments.map(s => s.amount).filter((v): v is number => v != null)
  return {
    shipments: shipments.length,
    orders: shipments.reduce((s, x) => s + x.ordersCount, 0),
    pieces: shipments.reduce((s, x) => s + x.pieces, 0),
    piecesKnown: shipments.some(s => s.piecesKnown),
    amount: amounts.length ? Math.round(amounts.reduce((s, v) => s + v, 0) * 100) / 100 : null,
    ordersWithoutAmount: shipments.reduce((s, x) => s + x.ordersWithoutAmount, 0),
  }
}

/**
 * Пересчёт отгрузки по подмножеству заказов — для фильтров на экране (09.12.2026).
 * Шапка отгрузки не должна называть сумму и число заказов, которых в списке не видно:
 * отфильтрованный список с итогом «как было» — это две разные цифры об одном.
 */
export function recountShipment(s: ViewShipment, orders: ViewOrder[]): ViewShipment {
  const withAmount = orders.filter(o => o.amount != null)
  const weights = orders.map(o => o.weightKg).filter((v): v is number => v != null)
  return {
    ...s,
    orders,
    ordersCount: orders.length,
    pieces: orders.reduce((n, o) => n + o.pieces, 0),
    piecesKnown: orders.some(o => o.linesKnown),
    weightKg: weights.length ? Math.round(weights.reduce((n, v) => n + v, 0) * 10) / 10 : null,
    amount: withAmount.length ? Math.round(withAmount.reduce((n, o) => n + (o.amount as number), 0) * 100) / 100 : null,
    ordersWithoutAmount: orders.length - withAmount.length,
  }
}

/** Ключ состояния заказа в отгрузке — им фильтруют список и по нему же он подписан. */
export function orderStateKey(o: ViewOrder): string {
  if (o.cash) return 'cash'
  if (o.paid == null || o.paid <= 0) return 'unpaid'
  if (o.orderTotal != null && o.paid + 1 < o.orderTotal) return 'partial'
  return o.upd ? 'paid_upd' : 'paid_no_upd'
}

export const ORDER_STATE_OPTIONS = [
  { value: 'unpaid', label: 'не оплачен' },
  { value: 'partial', label: 'оплачен частично' },
  { value: 'paid_no_upd', label: 'оплачен, УПД не выписан' },
  { value: 'paid_upd', label: 'оплачен, УПД выписан' },
  { value: 'cash', label: 'наличными (УПД не нужен)' },
]
