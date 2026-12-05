import { describe, it, expect } from 'vitest'
import { zipSync, unzipSync } from 'fflate'
import { buildVedomost, vedomostCells, vedomostFileName, MAX_LINES } from '@/lib/production/temperVedomost'
import { patchXlsx, colIndex, excelSerialDate } from '@/lib/production/xlsxCells'

const row = (o: Partial<Parameters<typeof buildVedomost>[0][number]> = {}) => ({
  orderNo: '05905', material: 'Прозрачное М1', thickness: 8, width: 2080, height: 415, qty: 1, ...o,
})

describe('сборка заявки', () => {
  it('длина — больший габарит, как в бланке', () => {
    const { lines } = buildVedomost([row({ width: 415, height: 2080 })])
    expect(lines[0]).toMatchObject({ length: 2080, width: 415 })
  })

  it('одинаковые размеры одного заказа складываются в одну строку', () => {
    const { lines } = buildVedomost([
      row({ qty: 1 }),
      row({ width: 415, height: 2080, qty: 2 }),   // тот же размер, другая ориентация
    ])
    expect(lines).toHaveLength(1)
    expect(lines[0].qty).toBe(3)
  })

  it('разные заказы с тем же размером не склеиваются: в «ПРИМ.» свой номер', () => {
    const { lines } = buildVedomost([row({ orderNo: '05905' }), row({ orderNo: '05912' })])
    expect(lines).toHaveLength(2)
    expect(lines.map(l => l.orderNo)).toEqual(['05905', '05912'])
  })

  it('не попавшее названо причиной, а не выброшено молча', () => {
    const { lines, skipped } = buildVedomost([
      row({ thickness: 12 }),
      row({ width: null }),
      row({ qty: 0 }),
      row({ thickness: null }),
    ])
    expect(lines).toHaveLength(0)
    expect(skipped.map(s => s.reason)).toEqual(['12 мм мы не делаем', 'нет габаритов', 'нулевое количество', 'толщина не указана'])
  })

  it('в бланке 46 мест: лишнее не теряется молча, а считается', () => {
    const many = Array.from({ length: 50 }, (_, i) => row({ width: 1000 + i, height: 500 }))
    const b = buildVedomost(many)
    expect(b.lines).toHaveLength(MAX_LINES)
    expect(b.overflow).toBe(4)
  })
})

describe('ячейки бланка', () => {
  it('первая строка — 7-я, заполняются только B..F', () => {
    const { lines } = buildVedomost([row({ qty: 3 })])
    const c = vedomostCells(lines, { requestNo: 57, day: '2026-12-05' })
    expect(c.B7).toBe('05905')
    expect(c.C7).toBe('Закалка стекла 8мм')
    expect(c.D7).toBe(2080)
    expect(c.E7).toBe(415)
    expect(c.F7).toBe(3)
    // колонок с формулами среди ячеек нет — их считает бланк
    expect(Object.keys(c).some(k => /^[GHIN]\d+$/.test(k))).toBe(false)
  })

  it('хвостовые строки чистятся: в шаблоне остались данные прошлой заявки', () => {
    const { lines } = buildVedomost([row()])
    const c = vedomostCells(lines, { day: '2026-12-05' })
    expect(c.B8).toBeNull()
    expect(c.C52).toBeNull()
  })

  it('номер заявки пустой — поле остаётся пустым, свою серию не начинаем', () => {
    const c = vedomostCells([], { day: '2026-12-05' })
    expect(c.E3).toBeNull()
    expect(vedomostFileName({ day: '2026-12-05' })).toBe('Заявка на закалку 05.12.2026.xlsx')
    expect(vedomostFileName({ requestNo: 57, day: '2026-12-05' })).toBe('Заявка на закалку № 57.xlsx')
  })

  it('дата — как её хранит Excel, без сдвига на день из московского пояса', () => {
    // Оракул — сам бланк подрядчика: в его XML у F3 (03.12.2026) стоит 46359.
    expect(excelSerialDate('2026-12-03')).toBe(46359)
    expect(excelSerialDate('2026-12-05') - excelSerialDate('2026-12-03')).toBe(2)
  })
})

// Патчер пишет файл, который уедет подрядчику: проверяем на собранной руками книге,
// что формулы и чужие ячейки остаются нетронутыми.
describe('патч xlsx', () => {
  const sheet = (inner: string) =>
    `<?xml version="1.0"?><worksheet><sheetData>${inner}</sheetData></worksheet>`

  const book = (inner: string) => zipSync({
    'xl/workbook.xml': new TextEncoder().encode(
      '<?xml version="1.0"?><workbook><sheets><sheet name="Бланк" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="1"/></workbook>'),
    'xl/_rels/workbook.xml.rels': new TextEncoder().encode(
      '<?xml version="1.0"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': new TextEncoder().encode(sheet(inner)),
    'xl/unrelated.xml': new TextEncoder().encode('<x>не трогать</x>'),
  })

  const read = (buf: Uint8Array) => new TextDecoder().decode(unzipSync(buf)['xl/worksheets/sheet1.xml'])

  it('значение заменяется, стиль ячейки сохраняется', () => {
    const out = read(patchXlsx(book('<row r="7"><c r="D7" s="12"><v>1</v></c></row>'), 'Бланк', { D7: 2080 }))
    expect(out).toContain('<c r="D7" s="12"><v>2080</v></c>')
  })

  it('ячейку с формулой не трогаем даже по ошибке', () => {
    const f = '<row r="7"><c r="G7" s="3"><f>SUM(A1:A2)</f><v>99</v></c></row>'
    const out = read(patchXlsx(book(f), 'Бланк', { G7: 1 }))
    expect(out).toContain('<f>SUM(A1:A2)</f>')
  })

  it('отсутствующая ячейка вставляется В ПОРЯДКЕ колонок, иначе Excel ругается на файл', () => {
    const out = read(patchXlsx(book('<row r="7"><c r="A7"><v>1</v></c><c r="G7"><f>X</f></c></row>'), 'Бланк', { C7: 'Закалка стекла 8мм' }))
    expect(out.indexOf('r="C7"')).toBeGreaterThan(out.indexOf('r="A7"'))
    expect(out.indexOf('r="C7"')).toBeLessThan(out.indexOf('r="G7"'))
  })

  it('текст уходит inline, экранируется и не портит XML', () => {
    const out = read(patchXlsx(book('<row r="7"><c r="B7"/></row>'), 'Бланк', { B7: 'A & B <тест>' }))
    expect(out).toContain('t="inlineStr"')
    expect(out).toContain('A &amp; B &lt;тест&gt;')
  })

  it('null очищает ячейку, но не удаляет её', () => {
    const out = read(patchXlsx(book('<row r="7"><c r="B7" s="4"><v>5</v></c></row>'), 'Бланк', { B7: null }))
    expect(out).toContain('<c r="B7" s="4"/>')
  })

  it('пересчёт при открытии включён: кэш прошлой заявки не покажется подрядчику', () => {
    const files = unzipSync(patchXlsx(book('<row r="7"><c r="B7"/></row>'), 'Бланк', { B7: 1 }))
    expect(new TextDecoder().decode(files['xl/workbook.xml'])).toContain('fullCalcOnLoad="1"')
  })

  it('остальные части книги остаются байт в байт', () => {
    const files = unzipSync(patchXlsx(book('<row r="7"><c r="B7"/></row>'), 'Бланк', { B7: 1 }))
    expect(new TextDecoder().decode(files['xl/unrelated.xml'])).toBe('<x>не трогать</x>')
  })

  it('нет такого листа — ошибка, а не тихо пустой файл', () => {
    expect(() => patchXlsx(book('<row r="7"/>'), 'Нет такого', { B7: 1 })).toThrow(/не найден/)
  })

  it('колонки считаются как в Excel', () => {
    expect([colIndex('A7'), colIndex('B7'), colIndex('Z1'), colIndex('AA1')]).toEqual([1, 2, 26, 27])
  })
})
