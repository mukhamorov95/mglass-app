import type { EntityTax, MarginPolicy, PercentKey } from './estimate'

// Ставки сметчика по юрлицам. Значения ниже — решения владельца 07.12.2026 (docs/smetchik/PLAN.md).
// Живые значения будут в справочнике smeta_rates (этап 2); здесь — заводские, которыми
// подменяется только отсутствующая в справочнике ставка, и вызывающий обязан сказать об этом.

export type SmetaRates = {
  asOf: string
  tax: EntityTax
  percents: Partial<Record<PercentKey, number>>
  partnerKnownPct: number | null     // известный партнёр вместо резерва (только розница)
  margin: MarginPolicy
  measure: { perVisit: number; conversion: number } | null   // замер: ₽ за выезд, доля выездов в продажу
  drawingPerShower: number | null
  installPerGlass: number | null
  deliveryPerOrder: { moscow: number; region: number } | null
  turnoverTaxForModelPct: number | null   // налоговая нагрузка для финмодели, % выручки с НДС
}

// Розница, ИП: НДС 5% без вычетов + УСН 6%, наполовину покрытый взносами → 3% с нового рубля.
// Итого 5/105 + 3%·100/105 = 7,62% чека.
export const IP_RATES: SmetaRates = {
  asOf: '2026-12-07',
  tax: { vatPct: 5, inputVatDeductible: false, turnoverTaxPct: 3 },
  percents: { manager: 2, realization: 3, partner: 3, other: 1 },
  partnerKnownPct: 10,
  margin: { target: { product: 40, install: 25, delivery: 25 }, min: 30, floor: 25 },
  measure: { perVisit: 2500, conversion: 0.8 },
  drawingPerShower: 1500,
  installPerGlass: 4500,
  deliveryPerOrder: { moscow: 3500, region: 5000 },
  turnoverTaxForModelPct: null,
}

// Опт, ООО ОСНО: НДС 22%, входной вычитается по строкам, где он есть. Налог на прибыль не переменный.
// 9,9% выручки с НДС — фактический НДС к уплате за 30 дней до 15.09.2026, только для финмодели.
export const OOO_RATES: SmetaRates = {
  asOf: '2026-12-07',
  tax: { vatPct: 22, inputVatDeductible: true, turnoverTaxPct: 0 },
  percents: { manager: 1 },
  partnerKnownPct: null,
  margin: { target: { product: 40, install: 25, delivery: 25 }, min: 30, floor: 25 },
  measure: null,
  drawingPerShower: null,
  installPerGlass: null,
  deliveryPerOrder: null,
  turnoverTaxForModelPct: 9.9,
}

// Налог с чека в процентах — для сверки с «7,62%» и с розничными фондами.
export function checkTaxPct(tax: EntityTax): number {
  const share = tax.vatPct / (100 + tax.vatPct) + tax.turnoverTaxPct / (100 + tax.vatPct)
  return Math.round(share * 10000) / 100
}

// Замер на проданную душевую: выезды без продажи оплачивает проданная.
export function measurePerSale(m: SmetaRates['measure']): number | null {
  if (!m || !(m.conversion > 0)) return null
  return Math.round(m.perVisit / m.conversion)
}

// Отсрочка платежа как доля чека: стоимость денег за дни отсрочки.
export function deferralPct(days: number, annualPct: number): number {
  if (!(days > 0) || !(annualPct > 0)) return 0
  return Math.round(annualPct * days / 365 * 100) / 100
}
