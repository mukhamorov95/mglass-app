import { describe, it, expect } from 'vitest'
import { buildPriceSnapshot, snapshotSummary, PRICE_SNAPSHOT_VERSION } from '@/lib/b2b/priceSnapshot'
import type { SnapshotSources } from '@/lib/b2b/priceSnapshot'
import { DEFAULT_B2B_RATES } from '@/lib/b2b/rates'

const mat = (id: number, name: string, thickness: number, cost: number, sale: number) =>
  ({ id, name, thickness, cost_price: cost, sale_price: sale, waste_percent: 30 } as never)

const svc = (id: number, name: string, type: string, value: number, cost: number) =>
  ({ id, name, type, value, cost_price: cost } as never)

const sources = (): SnapshotSources => ({
  materials: [
    mat(1, 'Прозрачное М1 8 мм', 8, 1000, 2000),
    mat(2, 'Сатин 6 мм', 6, 1500, 3000),
  ],
  services: [svc(10, 'Закалка', 'per_m2', 500, 300), svc(11, 'Плёнка', 'film', 900, 600)],
  facetPrices: [
    { type_mm: 10, cost_price: 400, sale_price: 900, transport_cost: 50, active: true },
    { type_mm: 20, cost_price: 600, sale_price: 1300, transport_cost: 50, active: false },
  ],
  holePrices: [{ id: 1, d_max: 20, t_max: 8, sale: 300, cost: 150 }],
  rates: DEFAULT_B2B_RATES,
  finance: { vatPercent: 22 },
})

const item = (over: Record<string, unknown> = {}) => ({
  materialId: 1, thickness: 8, hasFacet: false, facetTypeMm: null,
  services: [], holes: [], ...over,
} as never)

describe('снимок цен просчёта', () => {
  it('кладёт только использованные материалы, а не весь справочник', () => {
    const s = buildPriceSnapshot([item()], sources())
    expect(s.materials.map(m => m.id)).toEqual([1])
    expect(s.v).toBe(PRICE_SNAPSHOT_VERSION)
  })

  it('берёт услуги по id из позиций', () => {
    const s = buildPriceSnapshot([item({ services: [{ id: 10 }] })], sources())
    expect(s.services.map(x => x.name)).toEqual(['Закалка'])
  })

  it('синтетическая услуга позиции (надбавка, вырез) не считается дырой справочника', () => {
    // У надбавок и вырезов отрицательные id и своей строки справочника нет —
    // их цена целиком внутри позиции, поэтому в missing попадать они не должны.
    const s = buildPriceSnapshot([item({ services: [{ id: -1000001 }] })], sources())
    expect(s.services).toEqual([])
    expect(s.missing).toEqual([])
  })

  it('фацет берётся по использованной ширине и только активной строкой', () => {
    const a = buildPriceSnapshot([item({ hasFacet: true, facetTypeMm: 10 })], sources())
    expect(a.facet.map(f => f.type_mm)).toEqual([10])
    const b = buildPriceSnapshot([item({ hasFacet: true, facetTypeMm: 20 })], sources())
    expect(b.facet).toEqual([])
    expect(b.missing).toContain('фацет')
  })

  it('фацет не попадает в снимок, если у позиции он выключен', () => {
    const s = buildPriceSnapshot([item({ hasFacet: false, facetTypeMm: 10 })], sources())
    expect(s.facet).toEqual([])
    expect(s.missing).toEqual([])
  })

  it('отверстия кладутся, когда они в позиции есть', () => {
    const s = buildPriceSnapshot([item({ holes: [{ d: 12, n: 2 }] })], sources())
    expect(s.holes).toHaveLength(1)
  })

  it('пустой справочник под использованное — это дыра, и она названа', () => {
    const src = { ...sources(), materials: [], holePrices: [] }
    const s = buildPriceSnapshot([item({ holes: [{ d: 12, n: 1 }] })], src)
    expect(s.missing).toContain('материалы')
    expect(s.missing).toContain('отверстия')
  })

  it('ставки и НДС сохраняются как есть', () => {
    const s = buildPriceSnapshot([item()], sources())
    expect(s.finance.vatPercent).toBe(22)
    expect(s.rates.edgePerM).toBe(DEFAULT_B2B_RATES.edgePerM)
  })

  it('подпись отличает отсутствие снимка от пустого снимка', () => {
    expect(snapshotSummary(null)).toBe('снимка цен нет')
    const s = buildPriceSnapshot([item()], sources())
    expect(snapshotSummary(s)).toContain('1 материал(ов)')
  })
})
