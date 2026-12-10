import { describe, expect, it, vi } from 'vitest'
import { mirrorCost, mirrorLaborRows, MIRROR_LABOR_NAMES, type MirrorPricingData } from '@/lib/mirror/mirrorCost'
import { DEFAULT_B2B_RATES } from '@/lib/b2b/rates'
import { IP_RATES, OOO_RATES } from '@/lib/smeta'
import type { MirrorComponent } from '@/lib/mirror/mirrorQuote'

const LABOR = [
  { name: MIRROR_LABOR_NAMES.kit, cost_price: '200.00', active: true },
  { name: MIRROR_LABOR_NAMES.consumables, cost_price: '500.00', active: true },
  { name: MIRROR_LABOR_NAMES.plain, cost_price: '1000.00', active: true },
  { name: MIRROR_LABOR_NAMES.lit, cost_price: '3000.00', active: true },
]

const c = (o: Partial<MirrorComponent> & Pick<MirrorComponent, 'id' | 'component_type' | 'name' | 'cost_price'>): MirrorComponent =>
  ({ voltage: null, power_per_meter: null, max_power: null, unit: 'шт', pack_length_m: null, sort_order: 10, ...o })

// Справочник подсветки как в проде на 09.12.2026.
const COMPS: MirrorComponent[] = [
  c({ id: 52, component_type: 'led_strip', name: 'LUX 2835 12V 3000K', voltage: 12, power_per_meter: 9.6, cost_price: 88, unit: 'пог.м', pack_length_m: 5 }),
  c({ id: 58, component_type: 'power_supply', name: 'БП 48 Вт', voltage: 12, max_power: 48, cost_price: 161 }),
  c({ id: 59, component_type: 'power_supply', name: 'БП 72 Вт', voltage: 12, max_power: 72, cost_price: 263, sort_order: 11 }),
  c({ id: 36, component_type: 'frame', name: 'Труба 20х10', cost_price: 87, unit: 'м.п.', pack_length_m: 6 }),
  c({ id: 70, component_type: 'sensor', name: 'Датчик взмаха бесконтактный', cost_price: 450 }),
]

const data = (over: Partial<MirrorPricingData> = {}): MirrorPricingData => ({
  glass: [{ name: 'Серебро', t4: 820, t5: 1115, t6: 1230, waste_pct: 18 }],
  mgDiscount: 20,
  comps: COMPS,
  frameRates: { substrate_min: 1500, shape_complex: 600, metal: 1000, cutting: 1000, frame_consumables: 1000, painting: 4000, welding: 2500, assembly: 1500, fit_rect: 250, fit_curved: 500 },
  fins: [],
  glassRates: { rates: DEFAULT_B2B_RATES, missing: [] },
  labor: LABOR,
  smeta: { ooo: OOO_RATES, ip: IP_RATES, missing: [] },
  ...over,
})

const ALL = { top: true, bottom: true, left: true, right: true }

describe('честная себестоимость зеркала', () => {
  it('зеркало — по закупке с отходом, а не по прайсу продажи', () => {
    const { quote } = mirrorCost(data(), { width: 500, height: 700, lightMode: 'none' })
    expect(quote.glassCost).toBe(339)   // 0,35 м² × 1,18 × 820 ₽
  })

  it('круг — описанный квадрат без второго отхода, подложка и форма, без каркаса', () => {
    const { quote } = mirrorCost(data(), { width: 700, height: 700, shape: 'circle', lightMode: 'aura', sides: ALL, control: 'wave' })
    expect(quote.glassCost).toBe(402)   // 0,49 м² × 820 ₽
    const roles = [...quote.lines, ...quote.laborLines].map(l => l.role)
    expect(roles).toContain('substrate')
    expect(roles).toContain('shape')
    expect(roles).not.toContain('carcass')
    expect(quote.laborLines.find(l => l.role === 'substrate')!.unitPrice).toBe(1500)
    expect(quote.laborLines.find(l => l.role === 'shape')!.unitPrice).toBe(600)
    expect(quote.lines.find(l => l.role === 'wave')!.unitPrice).toBe(450)
  })

  it('подложка дороже минимума — по цене Ивана', () => {
    const { quote } = mirrorCost(data(), { width: 1200, height: 1200, shape: 'circle', lightMode: 'none', substratePrice: 2500 })
    expect(quote.laborLines.find(l => l.role === 'substrate')!.unitPrice).toBe(2500)
  })

  it('сборка и кромка видны, но в себестоимость не входят (оклад)', () => {
    const { quote, chain } = mirrorCost(data(), { width: 800, height: 1000, lightMode: 'aura', sides: ALL })
    const asm = quote.laborLines.find(l => l.label === MIRROR_LABOR_NAMES.lit)!
    const edge = quote.laborLines.find(l => l.role === 'edge')!
    expect(asm.own).toBe(true)
    expect(edge.own).toBe(true)
    const counted = [...quote.lines, ...quote.laborLines].filter(l => !l.own).reduce((s, l) => s + l.total, 0)
    expect(quote.directCost).toBe(quote.glassCost + counted)
    expect(chain.ooo.own.map(l => l.label)).toContain(MIRROR_LABOR_NAMES.lit)
  })

  it('прямоугольник с подсветкой — скрытый каркас по периметру', () => {
    const { quote } = mirrorCost(data(), { width: 800, height: 1000, lightMode: 'aura', sides: ALL })
    expect(quote.lines.some(l => l.role === 'carcass')).toBe(true)
  })

  it('39 одинаковых зеркал — лента бухтами на заказ, а не бухта на каждое', () => {
    const one = mirrorCost(data(), { width: 700, height: 700, shape: 'circle', lightMode: 'aura', sides: ALL })
    const many = mirrorCost(data(), { width: 700, height: 700, shape: 'circle', lightMode: 'aura', sides: ALL, quantity: 39 })
    const led1 = one.quote.lines.find(l => l.role === 'led_strip')!
    const led39 = many.quote.lines.find(l => l.role === 'led_strip')!
    expect(led1.qty).toBe(1)
    expect(led39.qty).toBe(18)          // 2,2 м × 39 = 85,8 м → 18 бухт по 5 м
    expect(led39.total).toBeLessThan(led1.total * 39)
    expect(many.quote.glassCost).toBe(Math.round(0.49 * 39 * 820))
  })
})

describe('металлическая рама', () => {
  it('металл, ЧПУ, газ и покраска — в себестоимости; сварщик и сборка — оклад', () => {
    const { quote } = mirrorCost(data(), { width: 700, height: 1600, lightMode: 'none', frame: 'metal', quantity: 2 })
    const fr = quote.lines.filter(l => l.role === 'frame_metal')
    expect(fr.filter(l => !l.own).map(l => [l.label, l.total])).toEqual([
      ['Металл на раму', 2000], ['Резка на ЧПУ (подряд)', 2000], ['Сварка: газ и расходники', 2000], ['Покраска RAL', 8000],
    ])
    expect(fr.filter(l => l.own).map(l => l.label)).toEqual(['Сварка (работа)', 'Сборка в раме'])
    expect(quote.hardwareCost).toBe(14000)
  })

  it('подгонка под раму: 250 ₽ прямоугольное, 500 ₽ кривое — сверх надбавки за форму', () => {
    const rect = mirrorCost(data(), { width: 700, height: 1600, frame: 'metal' })
    expect(rect.quote.laborLines.find(l => l.role === 'fit')!.unitPrice).toBe(250)
    const oval = mirrorCost(data(), { width: 700, height: 1600, shape: 'oval', frame: 'metal' })
    expect(oval.quote.laborLines.find(l => l.role === 'fit')!.unitPrice).toBe(500)
    expect(oval.quote.laborLines.some(l => l.role === 'shape')).toBe(true)
  })

  it('рама — отдельная позиция: части в сумме дают целое', () => {
    const { chain, parts } = mirrorCost(data(), { width: 700, height: 1600, frame: 'metal' })
    expect(parts).not.toBeNull()
    expect(parts!.frame.production.total + parts!.mirror.production.total).toBeCloseTo(chain.production.total, -1)
    expect(parts!.frame.retailTarget!.total + parts!.mirror.retailTarget!.total).toBeCloseTo(chain.retailTarget!.total, -1)
  })

  it('нет цены расходников рамы — пробел, а не ноль', () => {
    const d = data()
    const { quote } = mirrorCost({ ...d, frameRates: { ...d.frameRates, frame_consumables: 0 } }, { width: 700, height: 1600, frame: 'metal' })
    expect(quote.complete).toBe(false)
    expect(quote.missing.map(m => m.label)).toContain('Сварка: газ и расходники')
  })
})

describe('цепочка цены: ООО → ИП → розница', () => {
  it('себестоимость ИП — прайс ООО со скидкой M GLASS, розница — на цели ИП', () => {
    const { chain } = mirrorCost(data(), { width: 700, height: 700, shape: 'circle', lightMode: 'aura', sides: ALL, control: 'wave', quantity: 39 })
    expect(chain.oooPrice!.total).toBeGreaterThan(chain.production.total)
    expect(chain.ipCost!.total).toBe(Math.round(chain.oooPrice!.total * 0.8))
    expect(chain.retailTarget!.total).toBeGreaterThan(chain.ipCost!.total)
    expect(chain.retailMin!.total).toBeLessThan(chain.retailTarget!.total)
    // На цели ИП маржа ИП равна цели, а группе остаётся больше — ей достаётся и маржа ООО.
    expect(chain.at!.ipMarginPct).toBeCloseTo(40, 0)
    expect(chain.at!.groupMarginPct).toBeGreaterThan(chain.at!.ipMarginPct)
  })

  it('при заданном чеке считает маржу при нём', () => {
    const { chain } = mirrorCost(data(), { width: 700, height: 700, shape: 'circle', lightMode: 'aura', sides: ALL, quantity: 39, price: 39 * 11500 })
    expect(chain.at!.price).toBe(448500)
    expect(chain.at!.groupContribution).toBe(chain.at!.oooContribution + chain.at!.ipContribution)
  })
})

describe('комплектующие и расходники', () => {
  it('расходники подсветки — только у зеркала с подсветкой', () => {
    expect(mirrorLaborRows(LABOR, false).cost).toBe(200)
    expect(mirrorLaborRows(LABOR, true).cost).toBe(700)
  })
  it('нет строки или две строки — пропуск, а не ноль', () => {
    const r = mirrorLaborRows([...LABOR.slice(1), LABOR[1]], true)
    expect(r.missing).toEqual(['Комплектующие зеркала: нет строки', 'Расходники подсветки: строк 2'])
  })
})

vi.mock('server-only', () => ({}))

it('быстрый расчёт берёт комплектующие и цену КП из заводского расчёта для обоих зеркал', async () => {
  const pricing = await import('@/lib/mirror/mirrorCost')
  const { quickCalc } = await import('@/lib/quickCalc')
  const catalog = data()
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://localhost:54321')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key')
  const load = vi.spyOn(pricing, 'loadMirrorPricingData').mockResolvedValue(catalog)
  try {
    for (const lit of [false, true]) {
      const expected = mirrorCost(catalog, { width: 600, height: 800, lighting: lit, sides: ALL })
      const labels = expected.quote.laborLines.map(l => l.label)
      expect(labels).toContain(MIRROR_LABOR_NAMES.kit)
      expect(labels.includes(MIRROR_LABOR_NAMES.consumables)).toBe(lit)
      const actual = await quickCalc('mirror', 600, 800, { hasLighting: lit })
      expect(actual?.finalPrice).toBe(Math.round(expected.chain.retailTarget!.total / 10) * 10)
      expect(actual?.warnings).toEqual([])
    }
  } finally {
    load.mockRestore()
    vi.unstubAllEnvs()
  }
})
