import { describe, it, expect } from 'vitest'
import { estimate, priceAtMargin, b2bCostLines, b2bClientDelivery, showerCostLines, retailCostLines, IP_RATES, OOO_RATES, checkTaxPct, measurePerSale, deferralPct, type EstimateInput, type CostLine } from '@/lib/smeta'
import { orderContribution } from '@/lib/unitEconomics'

// Эталоны сметчика (docs/smetchik/PLAN.md, этап 1). Позиции заказов — из b2b_orders как есть,
// только суммы себестоимости, без имён клиентов. Старые цифры калькулятора записаны рядом,
// чтобы расхождение было видно в тесте, а не в переписке.

const ooo = (lines: CostLine[], price?: number, listPrice?: number): EstimateInput =>
  ({ entity: 'ooo', tax: OOO_RATES.tax, lines, percents: OOO_RATES.percents, margin: OOO_RATES.margin, price, listPrice })
const ip = (lines: CostLine[], price?: number): EstimateInput =>
  ({ entity: 'ip', tax: IP_RATES.tax, lines, percents: IP_RATES.percents, margin: IP_RATES.margin, price })

// #5466 (14.09.2026): прайс 17 594 ₽, скидка 20% → 14 075 ₽. В базе margin_percent = 26
// (калькулятор: кромка в себестоимости, НДС со всей себестоимости). Закалка без НДС (владелец 08.12).
const ORDER_5466 = [
  { category: 'стекло', costMaterial: 2258, costTempering: 639, costTransport: 154, costPackaging: 256, costEdge: 438, costFacet: 0 },
  { category: 'стекло', costMaterial: 1107, costTempering: 313, costTransport: 77, costPackaging: 125, costEdge: 215, costFacet: 0 },
  { category: 'стекло', costMaterial: 1107, costTempering: 313, costTransport: 77, costPackaging: 125, costEdge: 215, costFacet: 0 },
  { category: 'стекло', costMaterial: 2222, costTempering: 356, costTransport: 77, costPackaging: 143, costEdge: 208, costFacet: 0 },
]

describe('#5466 — опт, ООО', () => {
  const e = estimate(ooo(b2bCostLines(ORDER_5466), 14_075, 17_594))
  const a = e.atPrice!

  it('переменные без кромки, входной НДС только по стеклу: закалка без НДС (владелец 08.12)', () => {
    expect(e.cost).toBe(9349)
    expect(e.inputVat).toBe(1207)          // 6694 × 22/122
    expect(e.costNet).toBe(8142)
    expect(e.ownTotal).toBe(1076)
    expect(e.lines.find(l => l.key === 'transport')?.inputVat).toBe(false)
    expect(e.lines.find(l => l.key === 'tempering')?.inputVat).toBe(false)
  })

  it('экономика заказа вычитает НДС с закалки — на 292 ₽ больше, чем есть; плюс нет менеджера', () => {
    const c = orderContribution(14_075, ORDER_5466)
    expect(a.vatToPay - c.vatToPay).toBe(292)
    expect(a.contribution).toBe(c.contribution - 292 - a.percentsTotal)
    expect(a.percentsTotal).toBe(141)
  })

  it('маржа 28,2% — ниже минимума (калькулятор писал 26%, экономика заказа — 32%)', () => {
    expect(a.contribution).toBe(3254)
    expect(a.marginPct).toBe(28.2)
    expect(a.light).toBe('red')
  })

  it('цена для цели 40% — 16 899 ₽, на минимуме 30% — 14 442 ₽', () => {
    expect(e.priceForTarget).toBe(16_899)
    expect(e.priceForMin).toBe(14_442)
  })

  it('потолок скидки до минимума 30% — 17,9%, дали 20%; до цели 40% — 4%', () => {
    expect(a.maxDiscountPct).toBe(17.9)
    expect(Math.round((1 - (e.priceForTarget as number) / 17_594) * 1000) / 10).toBe(4)
  })
})

// #5479 (16.09.2026): прайс 4 774 ₽, скидка 10% → 4 297 ₽. Калькулятор взял материал 3 695 ₽
// (1,76 м² из раскроя на деталь 0,77 м²) и показал −2%. По норме справочника 30% — 2 102 ₽.
describe('#5479 — опт, расход по норме', () => {
  const item = { category: 'стекло', costTempering: 385, costTransport: 77, costPackaging: 92, costEdge: 144, costFacet: 0 }
  const byNorm = estimate(ooo(b2bCostLines([{ ...item, costMaterial: 2102 }]), 4297, 4774))
  const asSaved = estimate(ooo(b2bCostLines([{ ...item, costMaterial: 3695 }]), 4297, 4774))

  it('по норме — 34,1%, скидку можно было дать до 15,4%', () => {
    expect(byNorm.costNet).toBe(2277)
    expect(byNorm.atPrice!.marginPct).toBe(34.1)
    expect(byNorm.atPrice!.maxDiscountPct).toBe(15.4)
    expect(byNorm.priceForTarget).toBe(4726)
  })

  it('с расходом из раскроя — ниже пола, скидки нет', () => {
    expect(asSaved.atPrice!.light).toBe('below_floor')
    expect(asSaved.atPrice!.maxDiscountPct).toBe(0)
  })
})

// 0245 (01.10.2026): две душевые одного заказа, по три стекла, Подмосковье. Стекло от ООО,
// фурнитура обеих сразу. Маршрут SHOWROOM_COST_ROUTE при налоге 12% и замере 2 500 на каждую
// душевую давал остаток 19,4% / 21,4% чека. Сейчас: налог 7,62%, менеджер 3% (08.12), один
// выезд замера 2 500 / 0,8 на заказ — делится на две душевые.
describe('0245 — розница, ИП', () => {
  const shower = (glass: number, hardware: number) =>
    showerCostLines({ glass, hardware, glassCount: 3, orderItems: 2, zone: 'region', kmOutsideMkad: 0 }, IP_RATES)
  const m4 = estimate(ip(shower(16_344, 15_866).lines, 89_104))
  const m7 = estimate(ip(shower(27_030, 15_120).lines, 109_813))

  it('сдельная: чертёж 1 500, замер 3 125 на двоих, монтаж 13 500, доставка 2 500', () => {
    const by = Object.fromEntries(m4.lines.map(l => [l.key, l.amount]))
    expect(by).toMatchObject({ drawing: 1500, measure: 1563, install: 13_500, delivery: 2500 })
    expect(m4.cost).toBe(51_273)
  })

  it('налог 7,62% чека: НДС 5% + УСН 3% с нового рубля', () => {
    expect(checkTaxPct(IP_RATES.tax)).toBe(7.62)
    expect(Math.abs(m4.atPrice!.taxTotal - 89_104 * 0.0762)).toBeLessThan(2)
  })

  it('остаток М4 — 24,8% чека, маржа 26,1% без НДС', () => {
    expect(m4.atPrice!.contribution).toBe(22_132)
    expect(m4.atPrice!.remainsPctOfCheck).toBe(24.8)
    expect(m4.atPrice!.marginPct).toBe(26.1)
    expect(m4.atPrice!.light).toBe('red')
  })

  it('остаток М7 — 26,6% чека, маржа 28%', () => {
    expect(m7.atPrice!.remainsPctOfCheck).toBe(26.6)
    expect(m7.atPrice!.marginPct).toBe(28)
  })

  it('цена для цели: изделие 40%, монтаж и доставка 25% — 106 966 и 129 411 ₽', () => {
    expect(m4.groups.map(g => [g.group, g.priceForTarget])).toEqual([['product', 79_649], ['install', 23_049], ['delivery', 4268]])
    expect(m4.priceForTarget).toBe(106_966)
    expect(m7.priceForTarget).toBe(129_411)
  })

  it('с браком 3% цена для цели М4 — 109 355 ₽', () => {
    const e = estimate({ ...ip(shower(16_344, 15_866).lines), defectPct: 3 })
    expect(e.lines.find(l => l.key === 'defect')?.amount).toBe(Math.round((16_344 + 15_866 + 1500 + 1563) * 0.03))
    expect(e.priceForTarget).toBe(109_355)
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

  it('замер на проданное изделие: Москва и область с км от МКАД; отсрочка', () => {
    expect(measurePerSale(IP_RATES.measure)).toBe(3125)
    expect(measurePerSale(IP_RATES.measure, 20)).toBe(Math.round((2500 + 100 * 20) / 0.8))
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
      const seeded = [...sql.matchAll(new RegExp(`\\('${e}',\\s*'([a-z0-9_]+)',`, 'g'))].map(m => m[1]).sort()
      expect(seeded).toEqual([...SMETA_KEYS[e]].sort())
    }
  })
})

describe('ответы владельца 08.12.2026', () => {
  it('чертёж по изделию: зеркало 1 000, в раме 1 500, лофт по верху диапазона 5 000', () => {
    const d = (kind: 'mirror' | 'mirror_frame' | 'loft', loftDrawing?: number) =>
      retailCostLines({ kind, materials: [{ key: 'm', label: 'м', amount: 1000 }], withInstall: false, loftDrawing }, IP_RATES)
        .lines.find(l => l.key === 'drawing')?.amount
    expect([d('mirror'), d('mirror_frame'), d('loft'), d('loft', 3500), d('loft', 9000), d('loft', 1000)]).toEqual([1000, 1500, 5000, 3500, 5000, 3000])
  })

  it('монтажа зеркал и лофта ещё нет — смета говорит об этом, а не ставит ноль', () => {
    const r = retailCostLines({ kind: 'mirror', materials: [{ key: 'm', label: 'м', amount: 1000 }] }, IP_RATES)
    expect(r.missing).toContain('монтаж (зеркало)')
    expect(r.lines.some(l => l.key === 'install')).toBe(false)
  })

  it('замер по области без километров — в missing', () => {
    expect(showerCostLines({ glass: 1, hardware: 1, glassCount: 2, zone: 'region' }, IP_RATES).missing).toContain('км от МКАД для замера')
  })

  it('B2B: вырезы, матовка, пескоструй — свой цех; триплекс — подрядчик с НДС; фацет — без НДС', () => {
    const lines = b2bCostLines([{ category: 'стекло', costMaterial: 1000, costFacet: 300, services: [
      { name: 'Вырез внешний I категории', costPrice: 200 },
      { name: 'Матовка под сенсорную кнопку', costPrice: 200 },
      { name: 'Пескоструй по трафарету (рисунок/частичное)', costPrice: 500 },
      { name: 'Триплекс', costPrice: 700 },
    ] }])
    expect(lines.find(l => l.key === 'own_services')).toMatchObject({ amount: 900, own: true })
    expect(lines.find(l => l.key === 'services')).toMatchObject({ amount: 700, inputVat: true })
    expect(lines.find(l => l.key === 'facet')).toMatchObject({ amount: 300, inputVat: false })
  })

  it('B2B: доставка клиенту по зонам (черновик)', () => {
    const z = OOO_RATES.clientDelivery!
    expect([b2bClientDelivery(z, 0), b2bClientDelivery(z, 25), b2bClientDelivery(z, 50)]).toEqual([3500, 5000, 7000])
  })
})
