import { describe, it, expect } from 'vitest'
import {
  buildShipmentsView, invoiceOfOrder, periodTotals, recountShipment, orderStateKey,
  type ShipHead, type ShipInvoice, type ShipItem, type ShipOrderRow,
  type ViewOrder, type ViewShipment,
} from '@/lib/accounting/shipmentsView'

// Фикстура — настоящая форма прода: отгрузка Шовер Гласс 01.12.2026 (позиции поштучно) и
// рейс в Воронеж (заказ целиком, позиций нет).

const heads: ShipHead[] = [
  { id: 23, region: 'shower_glass', title: 'Шовер Гласс', ship_date: '2026-12-01', shipped_at: null, status: 'shipped' },
  { id: 17, region: 'voronezh', title: 'Воронеж к 09.11.2026', ship_date: '2026-11-09', shipped_at: null, status: 'shipped' },
]

const items: ShipItem[] = [
  { shipment_id: 23, order_id: 5858, line_key: 'a', qty: 1, label: 'Стекло сатинированное, 8 мм, 448×1699', weight_kg: 15.2, amount: 3014 },
  { shipment_id: 23, order_id: 5858, line_key: 'b', qty: 1, label: 'Стекло сатинированное, 8 мм, 606×1693', weight_kg: 20.5, amount: 4063 },
  { shipment_id: 23, order_id: 5970, line_key: 'a', qty: 1, label: 'Стекло прозрачное, 8 мм', weight_kg: 11, amount: 3514 },
]

// Скидка партнёра 10%: счёт выставлен на total_after_discount, прайс — total_sale_inc_vat.
const orders: ShipOrderRow[] = [
  { id: 5858, custom_number: null, client_name: 'ShowerGlass', client_order_number: '5038', total_sale_inc_vat: '11190.00', total_after_discount: '10071.00' },
  { id: 5970, custom_number: null, client_name: 'ShowerGlass', client_order_number: null, total_sale_inc_vat: '3904.00', total_after_discount: '3514.00' },
  { id: 4400, custom_number: null, client_name: 'GlassLuxury', client_order_number: null, total_sale_inc_vat: '52000.00', total_after_discount: null },
]

const invoices: ShipInvoice[] = [
  { id: 228, invoice_no: '05858', issued_at: '2026-11-05', order_ids: [5858], amount: 11190 },
  { id: 291, invoice_no: '05867–05965', issued_at: '2026-11-26', order_ids: [5858, 5970], amount: 410930 },
]

const build = (extra?: Partial<Parameters<typeof buildShipmentsView>[0]>) => buildShipmentsView({
  heads, items, links: [{ shipment_id: 17, order_id: 4400 }], orders, invoices,
  upds: [{ b2b_order_id: 5858, number: 695, year: 2026, doc_date: '2026-12-01' }],
  paid: new Map([[5858, 10071], [5970, 1000]]),
  ...extra,
})

describe('отгрузки для бухгалтерии', () => {
  it('позиции и сумма заказа складываются из строк отгрузки, а не из суммы заказа', () => {
    const sg = build().find(s => s.id === 23)!
    const o = sg.orders.find(x => x.orderId === 5858)!
    expect(o.linesKnown).toBe(true)
    expect(o.lines).toHaveLength(2)
    expect(o.amount).toBe(7077)          // уехала часть заказа
    expect(o.orderTotal).toBe(10071)     // весь заказ к оплате, после скидки
    expect(o.pieces).toBe(2)
    expect(o.weightKg).toBeCloseTo(35.7, 1)
  })

  it('рейс без позиций: заказ целиком, linesKnown=false, сумма из заказа', () => {
    const vrn = build().find(s => s.id === 17)!
    expect(vrn.orders).toHaveLength(1)
    const o = vrn.orders[0]
    expect(o.linesKnown).toBe(false)
    expect(o.lines).toEqual([])
    expect(o.amount).toBe(52000)
    // Штук в рейсе не считают — отгрузка не пишет «0 шт.», она молчит о штуках.
    expect(vrn.piecesKnown).toBe(false)
  })

  it('сумма отгрузки — сумма заказов; итог периода не считает неизвестное нулём', () => {
    const view = build()
    expect(view.find(s => s.id === 23)!.amount).toBe(7077 + 3514)
    const t = periodTotals(view)
    expect(t.shipments).toBe(2)
    expect(t.orders).toBe(3)
    expect(t.amount).toBe(7077 + 3514 + 52000)
    expect(t.ordersWithoutAmount).toBe(0)
  })

  it('сумма неизвестна — null, а не 0, и заказ попадает в счётчик «без суммы»', () => {
    const view = buildShipmentsView({
      heads: [heads[1]], items: [], links: [{ shipment_id: 17, order_id: 4400 }],
      orders: [{ ...orders[2], total_sale_inc_vat: null, total_after_discount: null }],
      invoices: [], upds: [], paid: new Map(),
    })
    expect(view[0].orders[0].amount).toBeNull()
    expect(view[0].amount).toBeNull()
    expect(view[0].ordersWithoutAmount).toBe(1)
    expect(periodTotals(view).amount).toBeNull()
  })

  it('сумма к оплате — после скидки, а не прайсовая (иначе оплаченный заказ «частично»)', () => {
    const o = build().find(s => s.id === 23)!.orders.find(x => x.orderId === 5858)!
    expect(o.orderTotal).toBe(10071)
    expect(o.paid).toBe(10071)                      // платёжка 1007 от 17.11
    expect(o.paid).toBeGreaterThanOrEqual(o.orderTotal as number)
  })

  it('скидки нет — сумма к оплате прайсовая', () => {
    const o = build().find(s => s.id === 17)!.orders[0]
    expect(o.orderTotal).toBe(52000)
  })

  it('счёт заказа — первичный, даже если заказ потом попал в объединённый', () => {
    expect(invoiceOfOrder(5858, invoices)?.invoice_no).toBe('05858')
    expect(invoiceOfOrder(5970, invoices)?.invoice_no).toBe('05867–05965')
    expect(invoiceOfOrder(4400, invoices)).toBeNull()
  })

  it('оплата и УПД подставляются по заказу; чужие не подмешиваются', () => {
    const sg = build().find(s => s.id === 23)!
    const paidOrder = sg.orders.find(o => o.orderId === 5858)!
    const partly = sg.orders.find(o => o.orderId === 5970)!
    expect(paidOrder.paid).toBe(10071)
    expect(paidOrder.upd).toEqual({ number: 695, year: 2026, date: '2026-12-01' })
    expect(partly.paid).toBe(1000)
    expect(partly.upd).toBeNull()
  })

  it('оплата наличными помечает заказ: УПД по нему не нужен', () => {
    const sg = build({ cashOrders: new Set([5858]) }).find(s => s.id === 23)!
    expect(sg.orders.find(o => o.orderId === 5858)!.cash).toBe(true)
    expect(sg.orders.find(o => o.orderId === 5970)!.cash).toBe(false)
    // Сумма отгрузки от формы оплаты не зависит — уехало то же самое.
    expect(sg.amount).toBe(7077 + 3514)
  })

  it('наличных нет — признак не придумывается', () => {
    expect(build().find(s => s.id === 23)!.orders.every(o => o.cash === false)).toBe(true)
  })

  it('заказа нет в базе — строка пропускается, отгрузка не падает', () => {
    const view = buildShipmentsView({
      heads: [heads[0]],
      items: [{ shipment_id: 23, order_id: 999999, line_key: 'a', qty: 1, label: 'x', weight_kg: 1, amount: 100 }],
      links: [], orders: [], invoices: [], upds: [], paid: new Map(),
    })
    expect(view[0].orders).toEqual([])
    expect(view[0].amount).toBeNull()
  })

  it('отгрузки идут новыми сверху', () => {
    expect(build().map(s => s.id)).toEqual([23, 17])
  })
})

describe('фильтры экрана: пересчёт отгрузки и ключ состояния', () => {
  const order = (p: Partial<ViewOrder>): ViewOrder => ({
    orderId: 1, orderNo: '05858', clientName: 'Шовер Гласс', clientOrderNo: null,
    linesKnown: true, lines: [], pieces: 2, weightKg: null, amount: 1000, orderTotal: 1000,
    invoiceNo: null, invoiceDate: null, paid: 1000, cash: false, upd: null, claim: null, ...p,
  })

  it('шапка отгрузки пересчитывается по оставшимся заказам', () => {
    const base: ViewShipment = {
      id: 1, date: '2026-12-01', title: 'Шовер Гласс', region: 'МО',
      orders: [order({ orderId: 1 }), order({ orderId: 2, amount: null })],
      ordersCount: 2, pieces: 4, piecesKnown: true, weightKg: null, amount: 1000, ordersWithoutAmount: 1,
    }
    const r = recountShipment(base, [base.orders[0]])
    expect(r.ordersCount).toBe(1)
    expect(r.amount).toBe(1000)
    expect(r.ordersWithoutAmount).toBe(0)
    expect(r.pieces).toBe(2)
  })

  it('пустое подмножество не превращает неизвестную сумму в ноль', () => {
    const base: ViewShipment = {
      id: 1, date: null, title: 'т', region: '—', orders: [], ordersCount: 0,
      pieces: 0, piecesKnown: false, weightKg: null, amount: null, ordersWithoutAmount: 0,
    }
    expect(recountShipment(base, []).amount).toBe(null)
  })

  it('ключ состояния заказа: наличные важнее оплаты и УПД', () => {
    expect(orderStateKey(order({ cash: true, paid: 1000, upd: null }))).toBe('cash')
    expect(orderStateKey(order({ paid: null }))).toBe('unpaid')
    expect(orderStateKey(order({ paid: 400 }))).toBe('partial')
    expect(orderStateKey(order({ paid: 1000 }))).toBe('paid_no_upd')
    expect(orderStateKey(order({ paid: 1000, upd: { number: 1, year: 2026, date: '2026-12-01' } }))).toBe('paid_upd')
  })
})

describe('платёжка клиента в отгрузках (Б4)', () => {
  it('реквизиты со слов клиента попадают в строку заказа', () => {
    const out = build({ invoices: [
      { id: 228, invoice_no: '05858', issued_at: '2026-11-05', order_ids: [5858], amount: 11190, payment_doc_no: ' 1007 ', payment_doc_date: '2026-11-17' },
    ] })
    const o = out.find(s2 => s2.id === 23)!.orders.find(x => x.orderId === 5858)!
    expect(o.claim).toEqual({ no: '1007', date: '2026-11-17' })
  })

  it('без реквизитов — null, а не пустая строка', () => {
    const o = build().find(s2 => s2.id === 23)!.orders.find(x => x.orderId === 5858)!
    expect(o.claim).toBe(null)
  })
})
