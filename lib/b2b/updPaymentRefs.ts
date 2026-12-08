// Поле 5 УПД («К платежно-расчетному документу») и счёт в основании [10] — этапы Б1 и Б2
// docs/accounting/ACCOUNTING_FLOW_ROUTE.md. Правила выведены из 14 образцов бухпрограммы
// (УПД 695–708 от 01.12.2026) и проверены по проду:
//
//   • Поле 5 — платёжка, которой клиент закрыл этот заказ, из ВЫПИСКИ БАНКА (doc_no, op_date),
//     по любому счёту заказа, включая объединённый. Заказ 5858 → счёт 05858 → платёжка 1007;
//     заказы объединённого счёта 05867–05965 → одна платёжка 1037 на девяти УПД (699–707).
//     Одна платёжка может стоять во многих УПД — это нормально, поле отвечает «чем закрыт
//     заказ», а не «какой счёт оплачен».
//   • Деньги ставит только выписка. Платёжка, приложенная клиентом в кабинете, — заявление, а
//     не факт, и в официальный документ до подтверждения банком не попадает (этап Б4).
//   • Оплаты нет — поле пустое, выдача не блокируется (образец УПД 708: счёт не оплачен).
//   • Основание [10] — ПЕРВИЧНЫЙ счёт заказа, даже если он отменён сворачиванием в
//     объединённый: УПД 699 ссылается на «Счёт на оплату № 05876 (5183) от 06.11.2026», а
//     этот счёт в базе `cancelled`. Поэтому статус счёта здесь не фильтр.

export type UpdPaymentDoc = { no: string; date: string }
export type UpdInvoiceRef = { no: string; date: string; clientNo: string | null }

export type PayRefInvoice = {
  id: number
  invoice_no: string | null
  issued_at: string | null
  order_ids: (number | string)[] | null
}

export type PayRefBankRow = {
  invoice_id: number | null
  doc_no: string | null
  op_date: string | null
}

const orderIdsOf = (inv: PayRefInvoice): number[] =>
  (inv.order_ids ?? []).map(v => Number(v)).filter(Number.isFinite)

/** Счета, в которых встречается заказ. Статус не важен: отменённый первичный счёт остаётся основанием. */
export function invoicesOfOrder(orderId: number, invoices: PayRefInvoice[]): PayRefInvoice[] {
  return invoices.filter(inv => orderIdsOf(inv).includes(orderId))
}

/**
 * Основание [10]: первичный счёт заказа — самый ранний из тех, где заказ единственный.
 * Таких нет (заказ сразу попал в объединённый счёт) — самый ранний из всех его счетов.
 */
export function updInvoiceRef(
  orderId: number, invoices: PayRefInvoice[], clientOrderNo: string | null | undefined,
): UpdInvoiceRef | null {
  const mine = invoicesOfOrder(orderId, invoices).filter(inv => (inv.invoice_no ?? '').trim() !== '')
  if (!mine.length) return null
  const byDate = (a: PayRefInvoice, b: PayRefInvoice) =>
    (a.issued_at ?? '').localeCompare(b.issued_at ?? '') || a.id - b.id
  const single = mine.filter(inv => orderIdsOf(inv).length === 1).sort(byDate)
  const pick = (single.length ? single : [...mine].sort(byDate))[0]
  return {
    no: (pick.invoice_no as string).trim(),
    date: pick.issued_at ?? '',
    clientNo: clientOrderNo?.trim() || null,
  }
}

/**
 * Поле 5: платёжки из выписки по всем счетам заказа. Повторы по (номер, дата) сворачиваются —
 * одна платёжка, разнесённая банком на несколько строк, в документе должна быть одна.
 */
export function updPaymentDocs(
  orderId: number, invoices: PayRefInvoice[], bankRows: PayRefBankRow[],
): UpdPaymentDoc[] {
  const ids = new Set(invoicesOfOrder(orderId, invoices).map(inv => inv.id))
  const seen = new Set<string>()
  const out: UpdPaymentDoc[] = []
  for (const r of bankRows) {
    if (r.invoice_id == null || !ids.has(Number(r.invoice_id))) continue
    const no = (r.doc_no ?? '').trim()
    const date = (r.op_date ?? '').trim()
    if (!no || !date) continue
    const key = `${no}|${date}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ no, date })
  }
  out.sort((a, b) => a.date.localeCompare(b.date) || a.no.localeCompare(b.no, 'ru', { numeric: true }))
  return out
}
