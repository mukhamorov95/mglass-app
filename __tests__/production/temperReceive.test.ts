import { describe, it, expect } from 'vitest'
import {
  awayByItem, awayProblem, oneSheetMarks, outstanding, positionRows, receiveText, restAsBroken, scanTarget,
  type ReceiveRow,
} from '@/lib/production/temperReceive'

const row = (p: Partial<ReceiveRow> & { id: number }): ReceiveRow => ({
  order_id: 5905, item_index: 0, line_key: 'k0', layer: 1, order_no: '05905', material: 'Стекло 8 мм',
  qty: 39, returned_qty: 0, broken_qty: 0, ...p,
})

describe('приёмка из печи по листам', () => {
  it('остаток — это отправленное минус вернувшееся минус бой', () => {
    expect(outstanding(row({ id: 1, qty: 39, returned_qty: 20, broken_qty: 2 }))).toBe(17)
    expect(outstanding(row({ id: 1, qty: 39, returned_qty: 39 }))).toBe(0)
  })

  it('нажатие принимает один лист, у триплекса — все стёкла пакета', () => {
    const rows = [row({ id: 1, layer: 1 }), row({ id: 2, layer: 2 }), row({ id: 3, layer: 3 })]
    const marks = oneSheetMarks(rows, 'returned')
    expect(marks).toHaveLength(3)
    expect(marks.every(m => m.returned === 1 && m.broken === 0)).toBe(true)
  })

  it('принятая целиком строка больше не получает отметок', () => {
    const rows = [row({ id: 1, layer: 1, returned_qty: 39 }), row({ id: 2, layer: 2, returned_qty: 10 })]
    expect(oneSheetMarks(rows, 'returned').map(m => m.id)).toEqual([2])
  })

  it('«остальное — бой» закрывает ровно остаток, а не всю строку', () => {
    const rows = [row({ id: 1, qty: 39, returned_qty: 36 }), row({ id: 2, qty: 5, returned_qty: 5 })]
    expect(restAsBroken(rows, 'не вернулось')).toEqual([{ id: 1, returned: 0, broken: 3, comment: 'не вернулось' }])
  })

  it('скан кода позиции берёт её строки', () => {
    const rows = [row({ id: 1, item_index: 1, layer: 1 }), row({ id: 2, item_index: 1, layer: 2 }), row({ id: 3, item_index: 7 })]
    const t = scanTarget(rows, { orderId: 5905, itemIndex: 1 })
    expect(t.kind).toBe('rows')
    if (t.kind === 'rows') { expect(t.rows.map(r => r.id)).toEqual([1, 2]); expect(t.pos).toBe(2) }
  })

  it('маршрутный лист с одной позицией в листе — принимаем её', () => {
    const t = scanTarget([row({ id: 1, item_index: 4 })], { orderId: 5905, itemIndex: null })
    expect(t.kind).toBe('rows')
    if (t.kind === 'rows') expect(t.pos).toBe(5)
  })

  it('маршрутный лист с несколькими позициями не выбирает за человека', () => {
    const rows = [row({ id: 1, item_index: 0 }), row({ id: 2, item_index: 3 })]
    const t = scanTarget(rows, { orderId: 5905, itemIndex: null })
    expect(t.kind).toBe('problem')
    if (t.kind === 'problem') expect(t.problem).toContain('2 позиции')
  })

  it('позиции нет в листе — говорим это, а не принимаем чужое', () => {
    const t = scanTarget([row({ id: 1, item_index: 0 })], { orderId: 7777, itemIndex: 0 })
    expect(t.kind).toBe('problem')
  })

  it('всё по позиции уже принято — это не ошибка кода, а сообщение человеку', () => {
    const t = scanTarget([row({ id: 1, item_index: 0, returned_qty: 39 })], { orderId: 5905, itemIndex: 0 })
    expect(t.kind).toBe('problem')
    if (t.kind === 'problem') expect(t.problem).toContain('уже принято')
  })

  it('строки позиции — только незакрытые', () => {
    const rows = [row({ id: 1, returned_qty: 39 }), row({ id: 2, layer: 2 })]
    expect(positionRows(rows, 5905, 0).map(r => r.id)).toEqual([2])
  })

  it('текст приёмки называет остаток, а не только «принято»', () => {
    expect(receiveText('05905', 2, { qty: 39, returned_qty: 7, broken_qty: 0 })).toBe('05905 Поз.2 — принято 7 из 39 · осталось 32')
    expect(receiveText('05905', 2, { qty: 39, returned_qty: 37, broken_qty: 2 })).toContain('принято всё')
  })
})

describe('ворота: что физически на закалке', () => {
  const batches = new Map([[1, true], [2, false]])
  const sent = (id: number) => batches.get(id) === true

  it('считает только отправленные листы и только первое стекло пакета', () => {
    const rows = [
      { ...row({ id: 1, item_index: 0, qty: 39, returned_qty: 20 }), batch: 1 },
      { ...row({ id: 2, item_index: 0, layer: 2, qty: 39, returned_qty: 20 }), batch: 1 },
      { ...row({ id: 3, item_index: 1, qty: 5 }), batch: 2 },
    ]
    const away = awayByItem(rows, sent, r => (r as typeof rows[number]).batch)
    expect(away.get(0)).toBe(19)
    expect(away.get(1)).toBeUndefined()
  })

  it('ничего не на закалке — ворот нет', () => {
    expect(awayProblem('Упаковка', 0, 39, 39)).toBeNull()
  })

  it('на закалке 19 из 39 — упаковать можно 20, 21-й отказ с числами', () => {
    expect(awayProblem('Упаковка', 19, 39, 20)).toBeNull()
    expect(awayProblem('Упаковка', 19, 39, 21)).toBe('Упаковка: 19 из 39 шт. ещё на закалке — отметить можно не больше 20.')
  })
})
