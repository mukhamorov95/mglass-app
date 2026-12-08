import { estimate, priceAtMargin, showerCostLines, type Estimate, type SmetaRates } from '@/lib/smeta'
import type { KitPriceResult } from '@/lib/configurator/kit'

// Цена конфигуратора душевой по сметчику (решение владельца 08.12.2026): розница считается
// только от ИП. Комплект модели даёт материалы (стекло и фурнитура по закупке), сметчик
// добавляет чертёж, замер, монтаж, доставку и брак, а цену даёт формула lib/smeta
// при двух маржах: цель (40%) и минимум (30%). Одна маржа на весь заказ, как в смете 0245:
// монтаж и доставка не идут «сверху» без маржи.
//
// «Быстрый просчёт» менеджеров считает по-старому и этот модуль не использует.

export type SmetaQuoteOptions = {
  orderItems?: number            // изделий в заказе: делят замер и доставку
  zone?: 'moscow' | 'region'
  kmOutsideMkad?: number
  withDelivery?: boolean
  withMeasure?: boolean          // по умолчанию — да; false — цена изделия без замера (владелец 08.12.2026)
  withInstall?: boolean          // по умолчанию — да; false — без монтажа: самостоятельный монтаж по схеме
}

export type SmetaQuote = {
  entity: 'ip'
  targetPct: number
  minPct: number
  priceTarget: number | null     // чек с НДС при цели маржи — его видит клиент
  priceMin: number | null        // чек при минимальной марже — ниже только с согласия владельца
  cost: number                   // себестоимость заказа с браком
  lines: { key: string; label: string; amount: number; how?: string }[]
  missing: string[]
  ratesAsOf: string
}

export function smetaShowerQuote(price: Pick<KitPriceResult, 'glassCost' | 'hardwareCost' | 'sections'>, rates: SmetaRates, opts: SmetaQuoteOptions = {}): SmetaQuote & { estimate: Estimate } {
  const { lines, missing } = showerCostLines({
    glass: price.glassCost, hardware: price.hardwareCost, glassCount: price.sections,
    orderItems: opts.orderItems, zone: opts.zone, kmOutsideMkad: opts.kmOutsideMkad,
    withDelivery: opts.withDelivery, withMeasure: opts.withMeasure, withInstall: opts.withInstall,
  }, rates)
  const targetPct = rates.margin.target.product
  const minPct = rates.margin.min
  const est = estimate({
    entity: 'ip', tax: rates.tax, lines, percents: rates.percents, defectPct: rates.defectPct,
    margin: { target: { product: targetPct, install: targetPct, delivery: targetPct }, min: minPct, floor: rates.margin.floor },
  })
  const defect = est.lines.find(l => l.key === 'defect')
  return {
    entity: 'ip', targetPct, minPct,
    // Одна маржа на весь заказ — цена от всей себестоимости сразу, без округления по группам.
    priceTarget: roundTen(priceAtMargin(est.costNet, targetPct, rates.tax, est.percentsPct)),
    priceMin: roundTen(est.priceForMin),
    cost: Math.round(est.cost),
    lines: [...lines, ...(defect ? [defect] : [])].map(l => ({ key: l.key, label: l.label, amount: Math.round(l.amount), ...(l.how ? { how: l.how } : {}) })),
    missing: [...missing, ...est.missing],
    ratesAsOf: rates.asOf,
    estimate: est,
  }
}

const roundTen = (n: number | null) => (n == null ? null : Math.round(n / 10) * 10)
