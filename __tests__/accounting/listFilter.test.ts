import { describe, it, expect } from 'vitest'
import { applyFilters, matchRow, parseAmount, EMPTY_FILTERS, filtersActive } from '@/lib/accounting/listFilter'

const f = (p: Partial<typeof EMPTY_FILTERS>) => ({ ...EMPTY_FILTERS, ...p })

describe('listFilter', () => {
  it('пустой фильтр не трогает список', () => {
    const rows = [{ a: 1 }, { a: 2 }]
    expect(filtersActive(EMPTY_FILTERS)).toBe(false)
    expect(applyFilters(rows, EMPTY_FILTERS, () => ({})).rows).toEqual(rows)
  })

  it('слова поиска ищутся по всем полям строки по отдельности', () => {
    const row = { text: ['Шовер Гласс', 5858, 'оплата по счёту'] }
    expect(matchRow(row, f({ q: 'шовер 5858' }))).toBe('yes')
    expect(matchRow(row, f({ q: 'ШОВЕР' }))).toBe('yes')
    expect(matchRow(row, f({ q: 'шовер 9999' }))).toBe('no')
  })

  it('сумма сравнивается по модулю, с допуском в полрубля', () => {
    expect(matchRow({ amount: -120000 }, f({ min: '100 000', max: '150000' }))).toBe('yes')
    expect(matchRow({ amount: 120000 }, f({ min: '120000', max: '120000' }))).toBe('yes')
    expect(matchRow({ amount: 99999 }, f({ min: '100000' }))).toBe('no')
  })

  it('неизвестная сумма или дата — не «не подходит», а «неизвестно»', () => {
    expect(matchRow({ amount: null }, f({ min: '1' }))).toBe('unknown')
    expect(matchRow({ date: null }, f({ from: '2026-12-01' }))).toBe('unknown')
    // без фильтра по сумме неизвестная сумма ничего не ломает
    expect(matchRow({ amount: null, text: ['Жданова'] }, f({ q: 'жданова' }))).toBe('yes')
  })

  it('дата документа берётся по дню, время не мешает', () => {
    const row = { date: '2026-11-17T09:12:00.000Z' }
    expect(matchRow(row, f({ from: '2026-11-17', to: '2026-11-17' }))).toBe('yes')
    expect(matchRow(row, f({ from: '2026-11-18' }))).toBe('no')
    expect(matchRow(row, f({ to: '2026-11-16' }))).toBe('no')
  })

  it('статус сравнивается точно, пустой статус строки не равен выбранному', () => {
    expect(matchRow({ status: 'paid' }, f({ status: 'paid' }))).toBe('yes')
    expect(matchRow({ status: 'unpaid' }, f({ status: 'paid' }))).toBe('no')
    expect(matchRow({ status: null }, f({ status: 'paid' }))).toBe('no')
    expect(matchRow({}, f({ status: 'paid' }))).toBe('unknown')
  })

  it('applyFilters отдаёт отобранные и считает скрытые неизвестные', () => {
    const rows = [
      { id: 1, sum: 100 as number | null },
      { id: 2, sum: 100000 as number | null },
      { id: 3, sum: null as number | null },
    ]
    const r = applyFilters(rows, f({ min: '1000' }), x => ({ amount: x.sum }))
    expect(r.rows.map(x => x.id)).toEqual([2])
    expect(r.unknown).toBe(1)
  })

  it('суммы разбираются из того, как их пишут люди', () => {
    expect(parseAmount('1 200,50')).toBe(1200.5)
    expect(parseAmount('1200 ₽')).toBe(1200)
    expect(parseAmount('')).toBe(null)
    expect(parseAmount('абв')).toBe(null)
  })
})
