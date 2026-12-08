import { describe, expect, it } from 'vitest'
import { mirrorCost, mirrorLaborRows, MIRROR_LABOR_NAMES, type MirrorPricingData } from '@/lib/mirror/mirrorCost'
import type { B2BRates } from '@/lib/b2b/rates'

const LABOR = [
  { name: MIRROR_LABOR_NAMES.kit, cost_price: '200.00', active: true },
  { name: MIRROR_LABOR_NAMES.plain, cost_price: '1000.00', active: true },
  { name: 'Сборка зеркала с пескоструем', cost_price: '1500.00', active: true },
  { name: MIRROR_LABOR_NAMES.lit, cost_price: '3000.00', active: true },
]

const data = (over: Partial<MirrorPricingData> = {}): MirrorPricingData => ({
  mirrors: [], mgDiscount: 0, comps: [], frameRates: {}, fins: [],
  glassRates: { rates: {} as B2BRates, missing: [] }, labor: LABOR, ...over,
})

describe('сборка и комплектующие зеркала', () => {
  it('берёт строку по точному имени, а не первую по подстроке', () => {
    expect(mirrorLaborRows(LABOR, false).cost).toBe(1200)
    expect(mirrorLaborRows(LABOR, true).cost).toBe(3200)
  })

  it('нет строки или две строки — пропуск, а не ноль', () => {
    const r = mirrorLaborRows([...LABOR.slice(1), LABOR[1]], false)
    expect(r.missing).toEqual(['Комплектующие зеркала: нет строки', 'Сборка зеркала: строк 2'])
  })

  it('сборка входит в себестоимость на каждое зеркало', () => {
    const { quote } = mirrorCost(data(), { width: 600, height: 800, quantity: 2, lightMode: 'none' })
    expect(quote.laborCost).toBe(2400)
    expect(quote.directCost).toBe(quote.glassCost + quote.hardwareCost + 2400)
    expect(quote.laborLines.map(l => l.total)).toEqual([400, 2000])
  })

  it('сборка из справочника подсветки не задваивается с materials', () => {
    const comps = [
      { id: 1, component_type: 'led_strip', name: 'лента', voltage: 12, power_per_meter: 9.6, max_power: null, cost_price: 88, unit: 'пог.м', pack_length_m: 5 },
      { id: 2, component_type: 'power_supply', name: 'БП', voltage: 12, power_per_meter: null, max_power: 72, cost_price: 263, unit: 'шт', pack_length_m: null },
      { id: 3, component_type: 'assembly', name: 'сборка', voltage: null, power_per_meter: null, max_power: null, cost_price: 2500, unit: 'шт', pack_length_m: null },
    ]
    const { quote } = mirrorCost(data({ comps }), { width: 600, height: 800, lightMode: 'aura' })
    expect(quote.laborLines.map(l => l.label)).toEqual([MIRROR_LABOR_NAMES.kit])
  })
})
