import { describe, it, expect } from 'vitest'
import { estimate, priceAtMargin, b2bCostLines, showerCostLines, IP_RATES, OOO_RATES, checkTaxPct, measurePerSale, deferralPct, type EstimateInput, type CostLine } from '@/lib/smeta'
import { orderContribution } from '@/lib/unitEconomics'

// Эталоны сметчика (docs/smetchik/PLAN.md, этап 1). Позиции заказов — из b2b_orders как есть,
// только суммы себестоимости, без имён клиентов. Старые цифры калькулятора записаны рядом,
// чтобы расхождение было видно в тесте, а не в переписке.

const ooo = (lines: CostLine[], price?: number, listPrice?: number): EstimateInput =>
  ({ entity: 'ooo', tax: OOO_RATES.tax, lines, percents: OOO_RATES.percents, margin: OOO_RATES.margin, price, listPrice })
const ip = (lines: CostLine[], price?: number): EstimateInput =>
  ({ entity: 'ip', tax: IP_RATES.tax, lines, percents: IP_RATES.percents, margin: IP_RATES.margin, price })

// #5466 (14.09.2026): прайс 17 594 ₽, скидка 20% → 14 075 ₽. В базе margin_percent = 26
// (калькулятор: кромка в себестоимости, НДС со всей себестоимости).
const ORDER_5466 = [
  { category: 'стекло', costMaterial: 2258, costTempering: 639, costTransport: 154, costPackaging: 256, costEdge: 438, costFacet: 0 },
  { category: 'стекло', costMaterial: 1107, costTempering: 313, costTransport: 77, costPackaging: 125, costEdge: 215, costFacet: 0 },
  { category: 'стекло', costMaterial: 1107, costTempering: 313, costTransport: 77, costPackaging: 125, costEdge: 215, costFacet: 0 },
  { category: 'стекло', costMaterial: 2222, costTempering: 356, costTransport: 77, costPackaging: 143, costEdge: 208, costFacet: 0 },
]

describe('#5466 — опт, ООО', () => {
  const e = estimate(ooo(b2bCostLines(ORDER_5466), 14_075, 17_594))
  const a = e.atPrice!

  it('переменные без кромки, входной НДС только по стеклу и закалке', () => {
    expect(e.cost).toBe(9349)
    expect(e.inputVat).toBe(1499)
    expect(e.costNet).toBe(7850)
    expect(e.ownTotal).toBe(1076)
    expect(e.lines.find(l => l.key === 'transport')?.inputVat).toBe(false)
  })

  it('совпадает с экономикой заказа до рубля, минус процент менеджера', () => {
    const c = orderContribution(14_075, ORDER_5466)
    expect(a.vatToPay).toBe(c.vatToPay)
    expect(a.contribution).toBe(c.contribution - a.percentsTotal)
    expect(a.percentsTotal).toBe(141)
  })

  it('маржа 30,7% (калькулятор писал 26%, экономика заказа — 32%)', () => {
    expect(a.contribution).toBe(3546)
    expect(a.marginPct).toBe(30.7)
    expect(a.light).toBe('amber')
  })

  it('цена для цели 40% — 16 292 ₽, на минимуме 30% — 13 923 ₽', () => {
    expect(e.priceForTarget).toBe(16_292)
    expect(e.priceForMin).toBe(13_923)
  })

  it('потолок скидки до минимума 30% — 20,9%; до цели 40% было бы 7,4%', () => {
    expect(a.maxDiscountPct).toBe(20.9)
    expect(Math.round((1 - (e.priceForTarget as number) / 17_594) * 1000) / 10).toBe(7.4)
  })
})

// #5479 (16.09.2026): прайс 4 774 ₽, скидка 10% → 4 297 ₽. Калькулятор взял материал 3 695 ₽
// (1,76 м² из раскроя на деталь 0,77 м²) и показал −2%. По норме справочника 30% — 2 102 ₽.
describe('#5479 — опт, расход по норме', () => {
  const item = { category: 'стекло', costTempering: 385, costTransport: 77, costPackaging: 92, costEdge: 144, costFacet: 0 }
  const byNorm = estimate(ooo(b2bCostLines([{ ...item, costMaterial: 2102 }]), 4297, 4774))
  const asSaved = estimate(ooo(b2bCostLines([{ ...item, costMaterial: 3695 }]), 4297, 4774))

  it('по норме — 36,1%, скидку можно было дать до 18%', () => {
    expect(byNorm.costNet).toBe(2208)
    expect(byNorm.atPrice!.marginPct).toBe(36.1)
    expect(byNorm.atPrice!.maxDiscountPct).toBe(18)
    expect(byNorm.priceForTarget).toBe(4582)
  })

  it('с расходом из раскроя — ниже пола, скидки нет', () => {
    expect(asSaved.atPrice!.light).toBe('below_floor')
    expect(asSaved.atPrice!.maxDiscountPct).toBe(0)
  })
})

// 0245 (01.10.2026): две душевые одного заказа, по три стекла, Подмосковье. Стекло от ООО,
// фурнитура обеих сразу. Маршрут SHOWROOM_COST_ROUTE при налоге 12%, менеджере 3% и замере
// без конверсии давал остаток 19,4% / 21,4% чека.
describe('0245 — розница, ИП', () => {
  const shower = (glass: number, hardware: number) =>
    showerCostLines({ glass, hardware, glassCount: 3, orderItems: 2, zone: 'region' }, IP_RATES)
  const m4 = estimate(ip(shower(16_344, 15_866).lines, 89_104))
  const m7 = estimate(ip(shower(27_030, 15_120).lines, 109_813))

  it('сдельная: чертёж 1 500, замер 3 125, монтаж 13 500, доставка 2 500', () => {
    const by = Object.fromEntries(m4.lines.map(l => [l.key, l.amount]))
    expect(by).toMatchObject({ drawing: 1500, measure: 3125, install: 13_500, delivery: 2500 })
    expect(m4.cost).toBe(52_835)
  })

  it('налог 7,62% чека: НДС 5% + УСН 3% с нового рубля', () => {
    expect(checkTaxPct(IP_RATES.tax)).toBe(7.62)
    expect(Math.abs(m4.atPrice!.taxTotal - 89_104 * 0.0762)).toBeLessThan(2)
  })

  it('остаток М4 — 24,1% чека (как в методике), маржа 25,3% без НДС', () => {
    expect(m4.atPrice!.contribution).toBe(21_461)
    expect(m4.atPrice!.remainsPctOfCheck).toBe(24.1)
    expect(m4.atPrice!.marginPct).toBe(25.3)
    expect(m4.atPrice!.light).toBe('red')
  })

  it('остаток М7 — 26,2% чека, маржа 27,5%', () => {
    expect(m7.atPrice!.remainsPctOfCheck).toBe(26.2)
    expect(m7.atPrice!.marginPct).toBe(27.5)
  })

  it('цена для цели: изделие 40%, монтаж и доставка 25% — 108 198 и 130 148 ₽', () => {
    expect(m4.groups.map(g => [g.group, g.priceForTarget])).toEqual([['product', 81_339], ['install', 22_662], ['delivery', 4197]])
    expect(m4.priceForTarget).toBe(108_198)
    expect(m7.priceForTarget).toBe(130_148)
  })
})

describe('инварианты ядра', () => {
  const lines: CostLine[] = [
    { key: 'glass', label: 'Стекло', amount: 10_000, inputVat: true },
    { key: 'transport', label: 'Доставка', amount: 500 },
    { key: 'install', label: 'Монтаж', group: 'install', amount: 3000 },
  ]

  it.each([['ooo', ooo], ['ip', ip]] as const)('%s: при цене для цели маржа равна цели ±0,1 п.п.', (_e, mk) => {
    const e = estimate(mk(lines.filter(l => !l.group)))
    const at = estimate(mk(lines.filter(l => !l.group), e.priceForTarget as number)).atPrice!
    expect(Math.abs(at.marginPct - 40)).toBeLessThanOrEqual(0.1)
  })

  it.each([['ooo', ooo], ['ip', ip]] as const)('%s: чек = переменные + налоги + проценты + остаток', (_e, mk) => {
    const a = estimate(mk(lines, 25_000)).atPrice!
    const e = estimate(mk(lines, 25_000))
    expect(e.cost + a.taxTotal + a.percentsTotal + a.contribution).toBe(25_000)
  })

  it('у ИП входной НДС не вычитается, даже если строка помечена', () => {
    expect(estimate(ip(lines)).inputVat).toBe(0)
  })

  it('при скидке ровно на потолок маржа падает до минимума', () => {
    const list = 30_000
    const d = estimate(ooo(lines, list)).atPrice!.maxDiscountPct as number
    expect(d).toBeGreaterThan(0)
    const at = estimate(ooo(lines, Math.round(list * (1 - d / 100)))).atPrice!
    expect(Math.abs(at.marginPct - 30)).toBeLessThanOrEqual(0.15)
  })

  it('цена не наценкой: себестоимость / (1 − доли)', () => {
    // ООО, 1% менеджер, цель 40%: E = 1000 / (1 − 0,40 − 0,01·1,22)
    expect(priceAtMargin(1000, 40, OOO_RATES.tax, 1)).toBe(Math.round(1000 / (1 - 0.4 - 0.0122) * 1.22))
    expect(priceAtMargin(1000, 99, OOO_RATES.tax, 1)).toBeNull()
  })

  it('замер на проданную душевую и отсрочка', () => {
    expect(measurePerSale(IP_RATES.measure)).toBe(3125)
    expect(deferralPct(30, 18)).toBe(1.48)
  })
})

describe('справочник smeta_rates → ставки ядра', () => {
  it('пустой справочник: заводские ставки и все ключи в missing', async () => {
    const { smetaRatesFromRows, SMETA_KEYS } = await import('@/lib/smeta/ratesStore')
    const { rates, missing } = smetaRatesFromRows('ip', null)
    expect(rates.tax).toEqual(IP_RATES.tax)
    expect([...missing].sort()).toEqual([...SMETA_KEYS.ip].sort())
  })

  it('строка справочника перебивает заводскую, чужое юрлицо не подмешивается', async () => {
    const { smetaRatesFromRows } = await import('@/lib/smeta/ratesStore')
    const { rates, missing } = smetaRatesFromRows('ooo', [
      { entity: 'ooo', key: 'manager_pct', value: '1.5' },
      { entity: 'ip', key: 'margin_min', value: 10 },
    ])
    expect(rates.percents.manager).toBe(1.5)
    expect(rates.margin.min).toBe(30)
    expect(missing).not.toContain('manager_pct')
  })

  it('правка: пол не выше минимума, минимум не выше цели, конверсия — доля', async () => {
    const { validateSmetaRate } = await import('@/lib/smeta/ratesStore')
    const cur = new Map([['margin_floor', 25], ['margin_min', 30], ['margin_target', 40]])
    expect(validateSmetaRate('ooo', 'margin_min', 45, cur)).toContain('выше цели')
    expect(validateSmetaRate('ooo', 'margin_floor', 31, cur)).toContain('Пол')
    expect(validateSmetaRate('ooo', 'margin_min', 32, cur)).toBeNull()
    expect(validateSmetaRate('ip', 'measure_conversion', 80, cur)).toContain('доля')
    expect(validateSmetaRate('ooo', 'measure_conversion', 0.8, cur)).toContain('Неизвестная')
  })

  it('миграция кладёт ровно те ключи, что читает ядро', async () => {
    const { readFileSync } = await import('node:fs')
    const { SMETA_KEYS } = await import('@/lib/smeta/ratesStore')
    const sql = readFileSync('supabase/migrations/20261211_smeta_rates.sql', 'utf8')
    for (const e of ['ip', 'ooo'] as const) {
      const seeded = [...sql.matchAll(new RegExp(`\\('${e}',\\s*'([a-z_]+)',`, 'g'))].map(m => m[1]).sort()
      expect(seeded).toEqual([...SMETA_KEYS[e]].sort())
    }
  })
})
