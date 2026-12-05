// Приёмка из печи по листам. Чистая логика: ни Supabase, ни React.
//
// Почему не «пикнул вернувшееся»: наклейку снимают ПЕРЕД печью и выбрасывают, и на
// вернувшемся стекле сканировать нечего (разбор 05.12.2026). Поэтому единица приёмки —
// нажатие: «+1» на строке = один лист принят. Скан остаётся там, где есть что пикнуть:
// маршрутный лист заказа едет с тележкой и в печь не кладётся.
//
// Триплекс: один физический лист — это пакет из 2–3 стёкол, каждое своей строкой. Принять
// лист — значит принять все слои этой позиции разом, иначе половина пакета осталась бы
// «на закалке» навсегда.

export type ReceiveRow = {
  id: number
  order_id: number
  item_index: number
  line_key: string
  layer: number
  order_no: string
  material: string
  qty: number
  returned_qty: number
  broken_qty: number
}

export type ReceiveMark = { id: number; returned: number; broken: number; comment: string }

export const outstanding = (r: Pick<ReceiveRow, 'qty' | 'returned_qty' | 'broken_qty'>) =>
  Math.max(0, r.qty - r.returned_qty - r.broken_qty)

/** Строки одной позиции (все слои пакета), у которых ещё что-то не принято. */
export function positionRows(rows: readonly ReceiveRow[], orderId: number, itemIndex: number): ReceiveRow[] {
  return rows.filter(r => r.order_id === orderId && r.item_index === itemIndex && outstanding(r) > 0)
}

export type ScanTarget =
  | { kind: 'rows'; rows: ReceiveRow[]; orderNo: string; pos: number }
  | { kind: 'problem'; problem: string }

/**
 * Что принять по отсканированному коду.
 * - код позиции (`MG-5905-1`, `MG-5905-1-3`) — эта позиция;
 * - код заказа (маршрутный лист `MG-5905`) — позиция одна: берём её; несколько — просим
 *   уточнить. Молча принять «первую попавшуюся» нельзя: ошибка приёмки стоит листа стекла.
 *
 * Номер листа из кода намеренно игнорируется: какой именно лист вернулся из печи, никто не
 * знает — наклейки сняты. Счёт «20 из 39» от этого не страдает, он считает штуки.
 */
export function scanTarget(
  rows: readonly ReceiveRow[],
  code: { orderId: number; itemIndex: number | null },
): ScanTarget {
  const ofOrder = rows.filter(r => r.order_id === code.orderId)
  if (ofOrder.length === 0) return { kind: 'problem', problem: 'Этой позиции нет в этом листе на закалку.' }

  if (code.itemIndex == null) {
    const items = [...new Set(ofOrder.filter(r => outstanding(r) > 0).map(r => r.item_index))]
    if (items.length === 0) return { kind: 'problem', problem: `${ofOrder[0].order_no}: по этому заказу в листе всё принято.` }
    if (items.length > 1) {
      return { kind: 'problem', problem: `${ofOrder[0].order_no}: в листе ${items.length} позиции этого заказа — отметьте нажатием, по какой из них лист.` }
    }
    const picked = positionRows(rows, code.orderId, items[0])
    return { kind: 'rows', rows: picked, orderNo: picked[0].order_no, pos: items[0] + 1 }
  }

  const mine = ofOrder.filter(r => r.item_index === code.itemIndex)
  if (mine.length === 0) return { kind: 'problem', problem: `${ofOrder[0].order_no} Поз.${code.itemIndex + 1}: этой позиции нет в этом листе.` }
  const open = mine.filter(r => outstanding(r) > 0)
  if (open.length === 0) return { kind: 'problem', problem: `${mine[0].order_no} Поз.${code.itemIndex + 1}: уже принято всё.` }
  return { kind: 'rows', rows: open, orderNo: open[0].order_no, pos: code.itemIndex + 1 }
}

/** Отметка «принят один лист позиции» — по листу на каждый слой пакета. */
export function oneSheetMarks(rows: readonly ReceiveRow[], as: 'returned' | 'broken', comment = ''): ReceiveMark[] {
  return rows.filter(r => outstanding(r) > 0).map(r => ({
    id: r.id,
    returned: as === 'returned' ? 1 : 0,
    broken: as === 'broken' ? 1 : 0,
    comment,
  }))
}

/**
 * «Остальное — бой»: всё, что не вернулось, закрывается боем.
 * Приёмка должна заканчиваться — лист, где навсегда висят «ждём 3 шт.», не говорит ни о
 * чём: по нему нельзя ни посчитать потери, ни поставить переделку.
 */
export function restAsBroken(rows: readonly ReceiveRow[], comment: string): ReceiveMark[] {
  return rows.filter(r => outstanding(r) > 0).map(r => ({ id: r.id, returned: 0, broken: outstanding(r), comment }))
}

/** «05905 Поз.2 — принято 7 из 39, осталось 32» — то, что человек слышит после нажатия. */
export function receiveText(orderNo: string, pos: number, row: Pick<ReceiveRow, 'qty' | 'returned_qty' | 'broken_qty'>): string {
  const left = outstanding(row)
  const head = `${orderNo} Поз.${pos}`
  if (left === 0) return `${head} — принято всё: ${row.returned_qty} из ${row.qty}${row.broken_qty ? `, бой ${row.broken_qty}` : ''}`
  return `${head} — принято ${row.returned_qty} из ${row.qty} · осталось ${left}`
}

/**
 * Сколько листов позиции физически на закалке: отправлено минус вернулось минус бой.
 * Это и есть ворота перед упаковкой: лист, который сейчас в печи за 30 км, упаковать
 * нельзя ни при каких обстоятельствах, и «отметили заранее» здесь — не оптимизация,
 * а потерянный заказ.
 */
export function awayByItem(rows: readonly ReceiveRow[], sentBatch: (batchId: number) => boolean, batchOf: (row: ReceiveRow) => number): Map<number, number> {
  const out = new Map<number, number>()
  for (const r of rows) {
    if (!sentBatch(batchOf(r))) continue
    if (r.layer !== 1) continue // пакет триплекса — один физический лист, считаем по первому стеклу
    const left = outstanding(r)
    if (left <= 0) continue
    out.set(r.item_index, (out.get(r.item_index) ?? 0) + left)
  }
  return out
}

/** «19 листов ещё на закалке» — причина отказа словами, а не кодом. */
export function awayProblem(stageLabel: string, away: number, total: number, wantDone: number): string | null {
  if (away <= 0) return null
  const max = Math.max(0, total - away)
  if (wantDone <= max) return null
  return `${stageLabel}: ${away} из ${total} шт. ещё на закалке — отметить можно не больше ${max}.`
}
