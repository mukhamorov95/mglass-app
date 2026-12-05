import { describe, it, expect } from 'vitest'
import {
  assumptionsOf, emptyLine, impossibleReasons, lineGaps, needsEdgeQuestion,
  said, specGaps, specReady, unresolvedMaterials, withDefaults, type QuoteSpec, type SpecLine,
} from '@/lib/b2b/quoteSpec'

/** Полная позиция: прозрачное 4 мм, 1320×1920, 2 шт. */
const full = (over: Partial<SpecLine> = {}): SpecLine => ({
  ...emptyLine(1),
  material: said('прозрачное'), materialId: 7,
  thicknessMm: said(4), widthMm: said(1320), heightMm: said(1920), quantity: said(2),
  ...over,
})

const spec = (lines: SpecLine[]): QuoteSpec => ({ inquiryId: 1, lines, delivery: null, comment: null })

describe('полнота ТЗ', () => {
  it('всё названо — пробелов нет', () => {
    expect(lineGaps(full())).toEqual([])
  })

  it('не назван материал, толщина или размер — цены не существует', () => {
    expect(lineGaps(full({ material: null }))).toContain('material')
    expect(lineGaps(full({ thicknessMm: null }))).toContain('thickness')
    expect(lineGaps(full({ widthMm: null }))).toContain('size')
    // Одна сторона без второй — это не размер.
    expect(lineGaps(full({ heightMm: null }))).toContain('size')
  })

  it('количество не названо — считаем 1 шт, это не пробел', () => {
    // Решение владельца 06.12: без количества смета всё равно уходит.
    expect(lineGaps(full({ quantity: null }))).toEqual([])
    expect(withDefaults(full({ quantity: null })).quantity).toEqual({ value: 1, origin: 'default' })
  })

  it('кромка не блокирует смету, но вопрос остаётся', () => {
    // Кромка входит в цену за м², ответ клиента её не меняет. Спросить надо
    // ради производства — и вместе со сметой, а не вместо неё.
    const line = full({ edge: null })
    expect(lineGaps(line)).toEqual([])
    expect(needsEdgeQuestion(line)).toBe(true)
    expect(needsEdgeQuestion(full({ edge: said('polished') }))).toBe(false)
  })
})

describe('материал назван, но его у нас нет', () => {
  it('это отказ, а не вопрос клиенту: своё дело он сделал', () => {
    const line = full({ material: said('тонированное серое'), materialId: null })
    expect(lineGaps(line)).toEqual([])
    expect(unresolvedMaterials(spec([line]))).toEqual(['тонированное серое'])
  })

  it('материал найден — отказывать не в чем', () => {
    expect(unresolvedMaterials(spec([full()]))).toEqual([])
  })
})

describe('заявка целиком', () => {
  it('готова, когда готова каждая позиция', () => {
    expect(specReady(spec([full(), { ...full(), n: 2 }]))).toBe(true)
    expect(specReady(spec([full(), { ...full(), n: 2, thicknessMm: null }]))).toBe(false)
  })

  it('пустая заявка не готова — считать нечего', () => {
    expect(specReady(spec([]))).toBe(false)
  })

  it('пробелы собираются без повторов: один вопрос, а не серия', () => {
    const s = spec([
      full({ thicknessMm: null }),
      { ...full(), n: 2, thicknessMm: null, widthMm: null },
    ])
    expect(specGaps(s).sort()).toEqual(['size', 'thickness'])
  })
})

describe('что агент подставил сам', () => {
  it('подставленное количество названо вслух', () => {
    const out = assumptionsOf(spec([full({ quantity: null })]))
    expect(out).toHaveLength(1)
    expect(out[0]).toContain('1 шт')
  })

  it('всё из слов клиента — допущений нет', () => {
    expect(assumptionsOf(spec([full()]))).toEqual([])
  })
})

describe('чего мы не делаем', () => {
  it('12 мм — отказ с заменой на 10 мм', () => {
    const [r] = impossibleReasons(full({ thicknessMm: said(12) }))
    expect(r.why).toContain('12 мм')
    expect(r.instead).toContain('10 мм')
  })

  it('фацет — отказ без замены, её нет', () => {
    const [r] = impossibleReasons(full({ facet: said(true) }))
    expect(r.what).toBe('фацет')
    expect(r.instead).toBeNull()
  })

  it('обычная позиция проходит', () => {
    expect(impossibleReasons(full())).toEqual([])
    expect(impossibleReasons(full({ thicknessMm: said(10) }))).toEqual([])
  })
})
