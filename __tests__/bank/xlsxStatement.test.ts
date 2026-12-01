import { describe, it, expect } from 'vitest'
import { parseStatement } from '@/lib/bank/parseStatement'
import { cellText, statementCsvFromGrid } from '@/lib/bank/xlsxStatement'

// Выписка ООО, как её отдаёт банк листом: шапка файла, затем два этажа
// заголовка — «Контрагент» растянут, «ИНН» этажом ниже.
const grid: (string | number | Date | null)[][] = [
  ['Выписка по счёту', null, null, null, null, null, null],
  ['Обороты кредит', null, 60000, null, null, null, null],
  [null, null, null, null, null, null, null],
  ['Дата', 'Номер документа', 'Дебет', 'Кредит', 'Контрагент', null, 'Назначение платежа'],
  [null, null, null, null, 'Наименование', 'ИНН', null],
  [new Date(2026, 10, 3), '77', null, 50000, 'ООО "Клиент"', '7700000001', 'Оплата по счёту 123'],
  ['04.11.2026', '78', 12000.5, null, 'ООО "Поставщик"', '7700000002', 'Лизинг'],
  ['05.11.2026', '79', null, 10000, 'ИП Иванов', '770000000004', 'Аванс; с точкой с запятой'],
]

describe('выписка листом Excel', () => {
  it('этажи шапки склеены: ИНН со второго этажа попадает в колонку', () => {
    const r = statementCsvFromGrid(grid)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.csv.split('\n')[0]).toBe('Дата;Номер документа;Дебет;Кредит;Контрагент;ИНН;Назначение платежа')
    expect(r.csv.split('\n')).toHaveLength(4)
  })

  it('разбор даёт направление, ИНН и сумму; точка с запятой внутри ячейки не ломает строку', () => {
    const g = statementCsvFromGrid(grid)
    if (!g.ok) throw new Error(g.error)
    const p = parseStatement(g.csv)
    expect(p.ok).toBe(true)
    if (!p.ok) return
    expect(p.rows.map(r => [r.date, r.direction, r.amount, r.inn])).toEqual([
      ['2026-11-03', 'in', 50000, '7700000001'],
      ['2026-11-04', 'out', 12000.5, '7700000002'],
      ['2026-11-05', 'in', 10000, '770000000004'],
    ])
    expect(p.rows[2].purpose).toBe('Аванс; с точкой с запятой')
    // Поступления сходятся с оборотом кредит из шапки файла
    expect(p.rows.filter(r => r.direction === 'in').reduce((s, r) => s + r.amount, 0)).toBe(60000)
  })

  it('однострочная шапка не съедает первую строку данных', () => {
    const one: (string | number | null)[][] = [
      ['Дата операции', 'Кредит', 'ИНН'],
      ['01.11.2026', 500, '7700000001'],
    ]
    const r = statementCsvFromGrid(one)
    if (!r.ok) throw new Error(r.error)
    expect(r.csv.split('\n')).toHaveLength(2)
    const p = parseStatement(r.csv)
    expect(p.ok && p.rows).toHaveLength(1)
  })

  it('лист не выписка — понятный отказ, а не пустой разбор', () => {
    expect(statementCsvFromGrid([['Товар', 'Цена'], ['Зеркало', 1000]])).toEqual({
      ok: false, error: 'В листе не нашлась строка с колонками «дата» и суммой — это выписка по счёту?',
    })
    expect(statementCsvFromGrid([['Дата', 'Кредит']])).toMatchObject({ ok: false })
  })

  it('дата из ячейки-даты и из текста читается одинаково', () => {
    expect(cellText(new Date(2026, 0, 9))).toBe('09.01.2026')
    expect(cellText('  01.12.2026 ')).toBe('01.12.2026')
    expect(cellText(null)).toBe('')
  })
})

describe('заголовок денежной колонки', () => {
  it('CSV с «Дебет»/«Кредит» признаётся выпиской (раньше отвергался целиком)', () => {
    const csv = 'Дата;Номер документа;Дебет;Кредит;Контрагент;ИНН;Назначение платежа\n01.12.2026;732;;30595,00;ООО "Контрагент";7700000003;Оплата'
    const p = parseStatement(csv)
    expect(p.ok).toBe(true)
    if (!p.ok) return
    expect(p.rows[0]).toMatchObject({ date: '2026-12-01', direction: 'in', amount: 30595, inn: '7700000003' })
  })
})
