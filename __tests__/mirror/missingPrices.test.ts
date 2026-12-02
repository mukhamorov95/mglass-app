import { describe, it, expect } from 'vitest'
import { calculateMirror, type MirrorInputs } from '@/lib/mirrorCalculator'
import { calculateMirrorUnified, type CalculateMirrorUnifiedInputs } from '@/lib/pricing/calculateMirrorUnified'

// Д2 (docs/intake/INTAKE_ROUTE.md): нет строки в справочнике → расчёт не подставляет
// число из кода, а называет, чего не хватает. Раньше кнопка стоила 400/800 ₽, а
// пескоструй 1200 ₽/м² — и ни одной такой строки в materials нет на проде вовсе.

const mat = (over: Record<string, unknown> = {}) => ({
  id: 1, name: 'Зеркало Серебро 4 мм', category: 'mirror', unit: 'м²',
  cost_price: 820, sale_price: 1950, active: true, ...over,
} as never)

const base: MirrorInputs = {
  width: 1000, height: 700,
  mirrorMaterial: mat(),
  mirrorCostPerM2: 1950,
  mirrorWastePct: 18, shapeModifierPct: 0, shape: 'rectangle',
  hasLighting: false,
  buttonType: 'none',
  hasSandblast: false,
  hasSubstrate: false, substratePrice: 0,
  hasFacet: false, facetTypeMm: null, facetCostPerM: 0, facetSalePerM: 0,
  hasInstallation: false, hasDelivery: false,
  partnerPercent: 0, discount: 0,
  margin: 40, standardMargin: 40, tax: 12, minMargin: 25,
}

const lc = (cost: number) => ({
  id: 64, name: 'Сенсорный выключатель', cost_price: cost, unit: 'шт',
  voltage: 12, color_temp: null, power_per_meter: null, max_power: null,
})

describe('розничный расчёт зеркала: пробел справочника назван, а не замещён', () => {
  it('кнопка без строки справочника — не строка себестоимости, а запись в missing', () => {
    const r = calculateMirror({ ...base, buttonType: 'sensor', buttonComponent: null }, [mat()], [])!
    expect(r.missing.some(m => m.includes('Сенсорная кнопка'))).toBe(true)
    expect(r.costLines.some(l => /кнопк|выключател/i.test(l.name))).toBe(false)
  })

  it('кнопка со строкой справочника — цена ровно из неё, и missing пуст', () => {
    const r = calculateMirror({ ...base, buttonType: 'sensor', buttonComponent: lc(150) }, [mat()], [])!
    const line = r.costLines.find(l => /выключател/i.test(l.name))
    expect(line?.total).toBe(150)
    expect(r.missing.some(m => m.includes('кнопка'))).toBe(false)
  })

  it('датчик взмаха, которого нет в справочнике, не стоит 800 ₽ из кода', () => {
    const r = calculateMirror({ ...base, buttonType: 'wave', buttonComponent: null }, [mat()], [])!
    expect(r.missing.some(m => m.includes('Датчик взмаха'))).toBe(true)
    expect(r.costLines.some(l => l.total === 800)).toBe(false)
  })

  it('пескоструй без ставки — missing, а не 1200 ₽/м² из кода', () => {
    const r = calculateMirror({ ...base, hasSandblast: true, sandblastRate: null }, [mat()], [])!
    expect(r.missing.some(m => m.includes('Пескоструй'))).toBe(true)
    expect(r.costLines.some(l => l.price === 1200)).toBe(false)
  })

  it('пескоструй со ставкой из справочника услуг считается по ней', () => {
    const r = calculateMirror(
      { ...base, hasSandblast: true, sandblastRate: { name: 'Пескоструй по трафарету', costPerM2: 1674 } },
      [mat()], [],
    )!
    const line = r.costLines.find(l => l.name === 'Пескоструй по трафарету')
    expect(line?.price).toBe(1674)
    // 1000×700 = 0,7 м² (площадь изделия, не раскрой)
    expect(line?.total).toBe(Math.round(0.7 * 1674))
  })

  it('без кнопки и пескоструя пробелов по ним нет', () => {
    const r = calculateMirror(base, [mat()], [])!
    expect(r.missing.filter(m => /кнопк|Пескоструй/i.test(m))).toEqual([])
  })

  it('сборка и комплектующие, которых нет в справочнике, тоже названы', () => {
    // На проде эти строки помечены is_v2_only, и розничный расчёт их не видит:
    // раньше позиция просто теряла сборку, и цена выходила ниже без следа.
    const r = calculateMirror(base, [mat()], [])!
    expect(r.missing.some(m => m.includes('Сборка зеркала'))).toBe(true)
    expect(r.missing.some(m => m.includes('Комплектующие зеркала'))).toBe(true)
  })
})

const uBase: CalculateMirrorUnifiedInputs = {
  width: 1000, height: 700, shape: 'rectangle',
  mirrorMaterial: mat(),
  mirrorCostPriceCostRow: 820,
  mirrorWastePct: 18, shapeModifierPct: 0,
  hasLighting: false,
  buttonType: 'none',
  hasSandblast: false,
  hasSubstrate: false, substratePrice: 0,
  hasFacet: false, facetTypeMm: null, facetCostPerM: 0,
  hasInstallation: false, hasDelivery: false,
  partnerPercent: 0, discount: 0,
  margin: 40, standardMargin: 40, tax: 12, minMargin: 0,
}

describe('унифицированный расчёт (B2B-вкладка «Зеркало+свет/рама»)', () => {
  it('кнопка без строки справочника называется в missing', () => {
    const r = calculateMirrorUnified({ ...uBase, buttonType: 'sensor', buttonComponent: null }, [mat()], [])!
    expect(r.missing.some(m => m.includes('Сенсорная кнопка'))).toBe(true)
  })

  it('кнопка со строкой справочника даёт строку себестоимости по её цене', () => {
    const r = calculateMirrorUnified({ ...uBase, buttonType: 'sensor', buttonComponent: lc(261) }, [mat()], [])!
    expect(r.costLines.find(l => /выключател/i.test(l.name))?.total).toBe(261)
  })

  it('пескоструй без ставки — missing, строки нет', () => {
    const r = calculateMirrorUnified({ ...uBase, hasSandblast: true, sandblastRate: null }, [mat()], [])!
    expect(r.missing.some(m => m.includes('Пескоструй'))).toBe(true)
    expect(r.costLines.some(l => /пескостру/i.test(l.name))).toBe(false)
  })

  it('отсутствие сборки и комплектующих в materials тоже названо', () => {
    const r = calculateMirrorUnified(uBase, [mat()], [])!
    expect(r.missing.some(m => m.includes('Сборка зеркала'))).toBe(true)
    expect(r.missing.some(m => m.includes('Комплектующие зеркала'))).toBe(true)
  })
})
