import { describe, it, expect } from 'vitest'
import { parseSpec } from '@/lib/b2b/parseSpec'
import { pickMaterial, quote, canQuote } from '@/lib/b2b/quoter'
import { emptyLine, said, type QuoteSpec, type SpecLine } from '@/lib/b2b/quoteSpec'
import { DEFAULT_B2B_RATES } from '@/lib/b2b/rates'
import type { B2BMaterial } from '@/lib/types'

const mat = (over: Partial<B2BMaterial>): B2BMaterial => ({
  id: 1, name: 'Прозрачное М1', category: 'стекло', thickness: 4,
  cost_price: 900, sale_price: 1800, vat_rate: 22, waste_percent: 10,
  active: true, passthrough: false, notes: null, created_at: '2026-01-01',
  sheet_width: 3210, sheet_height: 2250, pattern_direction: 'none',
  ...over,
} as B2BMaterial)

const MATERIALS: B2BMaterial[] = [
  mat({ id: 1, name: 'Прозрачное М1', category: 'стекло', thickness: 4 }),
  mat({ id: 2, name: 'Осветлённое CrystalVision', category: 'стекло', thickness: 4, sale_price: 2600 }),
  mat({ id: 3, name: 'Прозрачное М1', category: 'стекло', thickness: 6, sale_price: 2200 }),
  mat({ id: 4, name: 'Сатинированное бесцветное', category: 'сатин', thickness: 4, sale_price: 3100 }),
  mat({ id: 5, name: 'Серебро', category: 'зеркало', thickness: 4, sale_price: 2400 }),
]

const deps = { materials: MATERIALS, rates: DEFAULT_B2B_RATES }

const line = (over: Partial<SpecLine> = {}): SpecLine => ({
  ...emptyLine(1),
  material: said('прозрачное'), thicknessMm: said(4),
  widthMm: said(1000), heightMm: said(500), quantity: said(2),
  ...over,
})
const spec = (lines: SpecLine[]): QuoteSpec => ({ inquiryId: 1, lines, delivery: null, comment: null })

describe('подбор материала', () => {
  it('толщина должна совпасть точно', () => {
    const p = pickMaterial('прозрачное', 4, MATERIALS)
    expect(p.ok && p.material.id).toBe(1)
  })

  it('нет такой толщины — отказ, в котором названо что есть', () => {
    // «Посчитаем по ближайшей» — это чужая цена под видом ответа.
    const p = pickMaterial('прозрачное', 8, MATERIALS)
    expect(p.ok).toBe(false)
    if (!p.ok) {
      expect(p.why).toContain('8 мм не делаем')
      expect(p.available).toEqual([4, 6])
    }
  })

  it('осветлённое не подменяется прозрачным той же толщины', () => {
    const p = pickMaterial('осветлённое', 4, MATERIALS)
    expect(p.ok && p.material.id).toBe(2)
  })

  it('матовое ищется среди сатина, зеркало — среди зеркал', () => {
    expect(pickMaterial('матовое', 4, MATERIALS).ok && pickMaterial('матовое', 4, MATERIALS)).toMatchObject({ material: { id: 4 } })
    expect(pickMaterial('зеркало', 4, MATERIALS)).toMatchObject({ material: { id: 5 } })
  })

  it('зеркала 1,5 мм нет — отказ с перечнем толщин', () => {
    // Живая заявка: «10 зеркал диаметром 139мм, толщина 1.5мм».
    const p = pickMaterial('зеркало', 1.5, MATERIALS)
    expect(p.ok).toBe(false)
    if (!p.ok) expect(p.available).toEqual([4])
  })
})

describe('три исхода и только три', () => {
  it('полное ТЗ — смета с суммой', () => {
    const r = quote(spec([line()]), deps)
    expect(r.kind).toBe('quote')
    if (r.kind === 'quote') {
      expect(r.lines).toHaveLength(1)
      expect(r.total).toBeGreaterThan(0)
      expect(r.lines[0].included).toContain('кромка')
    }
  })

  it('неполное ТЗ — вопрос и ни одной цифры цены', () => {
    const r = quote(spec([line({ thicknessMm: null })]), deps)
    expect(r.kind).toBe('incomplete')
    if (r.kind === 'incomplete') {
      expect(r.gaps).toContain('thickness')
      expect(r.questions.join(' ')).toContain('толщина')
      expect(JSON.stringify(r)).not.toMatch(/total|₽/)
    }
  })

  it('невозможное — отказ, а не вопрос', () => {
    const r = quote(spec([line({ thicknessMm: said(12) })]), deps)
    expect(r.kind).toBe('refused')
    if (r.kind === 'refused') expect(r.reasons[0].instead).toContain('10 мм')
  })

  it('материала нет в справочнике — тоже отказ, клиент своё дело сделал', () => {
    const r = quote(spec([line({ thicknessMm: said(8) })]), deps)
    expect(r.kind).toBe('refused')
    if (r.kind === 'refused') expect(r.reasons[0].why).toContain('есть 4, 6 мм')
  })

  it('пустая заявка не даёт сметы', () => {
    expect(quote(spec([]), deps).kind).toBe('incomplete')
  })
})

describe('отверстия и вырезы', () => {
  it('позиция с отверстиями уходит человеку, а не считается наполовину', () => {
    // С 25.11 отверстия и вырезы считаются отдельными справочниками и в calcItem
    // не входят: посчитать без них значит занизить смету.
    const r = quote(spec([line({ holes: said(8) })]), deps)
    expect(r.kind).toBe('refused')
    if (r.kind === 'refused') expect(r.reasons[0].why).toContain('отверстия')
    expect(canQuote(spec([line({ holes: said(8) })]))).toBe(false)
  })
})

describe('что агент сказал вслух', () => {
  it('подставленное количество попадает в допущения', () => {
    const r = quote(spec([line({ quantity: null })]), deps)
    expect(r.kind).toBe('quote')
    if (r.kind === 'quote') expect(r.assumptions[0]).toContain('1 шт')
  })

  it('кромка не названа — вопрос идёт вместе со сметой', () => {
    const r = quote(spec([line({ edge: null })]), deps)
    if (r.kind === 'quote') {
      expect(r.total).toBeGreaterThan(0)
      expect(r.questions[0]).toContain('торец')
      expect(r.questions[0]).toContain('не влияет')
    }
  })

  it('кромка названа — лишнего вопроса нет', () => {
    const r = quote(spec([line({ edge: said('polished') })]), deps)
    if (r.kind === 'quote') expect(r.questions).toEqual([])
  })
})

describe('цена — из того же калькулятора', () => {
  it('закалка поднимает сумму и названа во «что включено»', () => {
    const plain = quote(spec([line()]), deps)
    const hard = quote(spec([line({ tempered: said(true) })]), deps)
    if (plain.kind === 'quote' && hard.kind === 'quote') {
      expect(hard.total).toBeGreaterThan(plain.total)
      expect(hard.lines[0].included).toContain('закалка')
    }
  })

  it('больше штук — больше сумма', () => {
    const one = quote(spec([line({ quantity: said(1) })]), deps)
    const ten = quote(spec([line({ quantity: said(10) })]), deps)
    if (one.kind === 'quote' && ten.kind === 'quote') {
      expect(ten.total).toBeGreaterThan(one.total)
    }
  })
})

describe('артикул в B2B-заявке', () => {
  const ordinary = mat({ id: 401, category: 'тонированное', name: 'Тонированное (бронза/графит)', thickness: 8, sale_price: 3500 })
  const patterned = { ...ordinary, id: 402, name: 'МОРУ БРОНЗА тонированное в массе', sale_price: 9000 }
  const catalog = { ...deps, materials: [patterned, ordinary], discountPercent: 10 }
  const inquiry = (quoteText: string, id: number | null = null) =>
    spec([line({ material: said('тонированное'), thicknessMm: said(8), quote: quoteText, materialId: id })])

  it('находит полное название в тексте независимо от порядка справочника', () => {
    const result = quote(inquiry('Тонированное стекло (бронза/графит) 8 мм'), catalog)
    expect(result).toMatchObject({ kind: 'quote', lines: [{ materialId: ordinary.id }] })
    expect(result).toEqual(quote(inquiry('артикул', ordinary.id), catalog))
  })

  it('принимает артикул вместо названия в тексте', () => {
    const { spec, doubts } = parseSpec('Материал №401 8 мм, 800×1206 мм, 1 шт.')
    expect(doubts).toEqual([])
    expect(quote(spec, catalog)).toMatchObject({ kind: 'quote', lines: [{ materialId: 401 }] })
  })

  it('просит менеджера выбрать один из подходящих артикулов, затем пересчитывает', () => {
    const generic = inquiry('Тонированное 8 мм')
    const waiting = quote(generic, catalog)
    expect(waiting).toMatchObject({ kind: 'incomplete', materialChoices: [{ line: 1, options: [{ id: 402 }, { id: 401 }] }] })
    expect(waiting).not.toHaveProperty('total')
    expect(quote(generic, catalog, { 1: 401 })).toEqual(quote(inquiry('', 401), catalog))
    expect(quote(generic, catalog, { 1: 999 })).toEqual(waiting)
    expect(quote(inquiry('', 999), catalog).kind).toBe('refused')
  })

  it('не применяет скидку повторно поверх индивидуальной цены', () => {
    const special = { ...ordinary, clientPriced: true }
    const exact = inquiry('', special.id)
    expect(quote(exact, { ...catalog, materials: [special] })).toEqual(
      quote(exact, { ...catalog, materials: [special], discountPercent: 0 }))
  })
})
