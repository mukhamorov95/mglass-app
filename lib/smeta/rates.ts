import type { EntityTax, MarginPolicy, PercentKey } from './estimate'

export type RetailKind = 'shower' | 'mirror' | 'mirror_frame' | 'loft'
export const RETAIL_KIND_LABEL: Record<RetailKind, string> = { shower: 'душевая', mirror: 'зеркало', mirror_frame: 'зеркало в раме', loft: 'лофт' }

// Ставки сметчика по юрлицам. Значения ниже — решения владельца 07.12.2026 (docs/smetchik/PLAN.md).
// Живые значения будут в справочнике smeta_rates (этап 2); здесь — заводские, которыми
// подменяется только отсутствующая в справочнике ставка, и вызывающий обязан сказать об этом.

export type SmetaRates = {
  asOf: string
  tax: EntityTax
  percents: Partial<Record<PercentKey, number>>
  partnerKnownPct: number | null     // известный партнёр вместо резерва (только розница)
  margin: MarginPolicy
  measure: { perVisit: number; perKmOutsideMkad: number; conversion: number } | null   // замер: ₽ за выезд по Москве, ₽/км от МКАД, доля выездов в продажу
  drawing: Record<RetailKind, number> | null   // чертёж конструктора на изделие
  drawingLoftMax: number | null                // лофт — 3 000–5 000 ₽ по сложности, сверху диапазона
  installPerGlass: number | null
  deliveryPerOrder: { moscow: number; region: number } | null
  turnoverTaxForModelPct: number | null   // налоговая нагрузка для финмодели, % выручки с НДС
  defectPct: number                       // брак и переделки, % от переменных изделий
  clientDelivery: { insideMkad: number; upTo30km: number; perKmOver30: number } | null   // B2B, черновик
}

// Брак и переделки — 3%, пока нет своего факта (владелец 08.12.2026: «заложи общемировую»).
// Опубликованной отраслевой нормы не нашлось; у производителей закалённого стекла в отчётах
// поставщиков ПО для контроля качества брак 4,5–4,8% до наладки и 1,5–2% после. Берём середину.
// Свой факт — отметка «переделка за наш счёт» (lib/b2b/ownCostRemake.ts) с 09.11.2026: пересчитать
// раз в квартал, когда накопится.
export const DEFECT_PCT = 3

// Розница, ИП: НДС 5% без вычетов + УСН 6%, наполовину покрытый взносами → 3% с нового рубля.
// Итого 5/105 + 3%·100/105 = 7,62% чека.
export const IP_RATES: SmetaRates = {
  asOf: '2026-12-07',
  tax: { vatPct: 5, inputVatDeductible: false, turnoverTaxPct: 3 },
  // Менеджер 3% — для сметы (владелец 08.12.2026); выплата — по прогрессивной шкале lib/commissionTiers.ts.
  percents: { manager: 3, realization: 3, partner: 3, other: 1 },
  partnerKnownPct: 10,
  margin: { target: { product: 40, install: 25, delivery: 25 }, min: 30, floor: 25 },
  // Замер: Москва 2 500 ₽, область — 2 500 ₽ + 100 ₽ за км от МКАД (владелец 08.12.2026).
  measure: { perVisit: 2500, perKmOutsideMkad: 100, conversion: 0.8 },
  // Чертёж: душевая 1 500, зеркало 1 000, в раме 1 500, лофт 3 000–5 000 (владелец 08.12.2026).
  drawing: { shower: 1500, mirror: 1000, mirror_frame: 1500, loft: 3000 },
  drawingLoftMax: 5000,
  installPerGlass: 4500,
  deliveryPerOrder: { moscow: 3500, region: 5000 },
  turnoverTaxForModelPct: null,
  defectPct: DEFECT_PCT,
  clientDelivery: null,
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
  drawing: null,
  drawingLoftMax: null,
  installPerGlass: null,
  deliveryPerOrder: null,
  turnoverTaxForModelPct: 9.9,
  defectPct: DEFECT_PCT,
  // Себестоимость доставки — выплата монтажникам (владелец 08.12.2026); суммы по зонам — черновик.
  clientDelivery: { insideMkad: 3500, upTo30km: 5000, perKmOver30: 100 },
}

// Налог с чека в процентах — для сверки с «7,62%» и с розничными фондами.
export function checkTaxPct(tax: EntityTax): number {
  const share = tax.vatPct / (100 + tax.vatPct) + tax.turnoverTaxPct / (100 + tax.vatPct)
  return Math.round(share * 10000) / 100
}

// Замер на проданное изделие: выезды без продажи оплачивает проданное. kmOutsideMkad — для области.
export function measurePerSale(m: SmetaRates['measure'], kmOutsideMkad = 0): number | null {
  if (!m || !(m.conversion > 0)) return null
  const visit = m.perVisit + m.perKmOutsideMkad * Math.max(0, kmOutsideMkad)
  return Math.round(visit / m.conversion)
}

// Отсрочка платежа как доля чека: стоимость денег за дни отсрочки.
export function deferralPct(days: number, annualPct: number): number {
  if (!(days > 0) || !(annualPct > 0)) return 0
  return Math.round(annualPct * days / 365 * 100) / 100
}
