import type { SupabaseClient } from '@supabase/supabase-js'
import type { Entity } from './estimate'
import { IP_RATES, OOO_RATES, type SmetaRates } from './rates'

// Справочник smeta_rates → ставки ядра. Нет строки — заводское значение из rates.ts и запись
// в missing: тихая подмена — та же ошибка, что тихий ноль (правило lib/b2b/rates.ts).

export type SmetaRateRow = {
  entity: Entity; key: string; label?: string; unit?: string; base?: string
  value: number | string | null; sort?: number; source?: string | null; review?: string | null
  updated_at?: string | null; updated_by?: string | null
}

const DEFAULTS: Record<Entity, SmetaRates> = { ip: IP_RATES, ooo: OOO_RATES }

// Ключи, которые ядро читает у каждого юрлица. Остальные строки справочника — для людей.
export const SMETA_KEYS: Record<Entity, string[]> = {
  ip: ['vat_pct', 'turnover_tax_pct', 'manager_pct', 'realization_pct', 'partner_pct', 'partner_known_pct', 'acquiring_pct', 'other_pct',
    'measure_per_visit', 'measure_per_km_mkad', 'measure_conversion',
    'drawing_per_shower', 'drawing_per_mirror', 'drawing_per_mirror_frame', 'drawing_per_loft_min', 'drawing_per_loft_max', 'install_per_glass', 'delivery_moscow', 'delivery_region',
    'margin_target', 'margin_target_install', 'margin_target_delivery', 'margin_min', 'margin_floor', 'defect_pct'],
  ooo: ['vat_pct', 'turnover_tax_pct', 'model_tax_load_pct', 'manager_pct', 'acquiring_pct', 'deferral_annual_pct',
    'margin_target', 'margin_target_install', 'margin_target_delivery', 'margin_min', 'margin_floor', 'defect_pct',
    'client_delivery_mkad', 'client_delivery_30km', 'client_delivery_per_km'],
}

function defaultOf(entity: Entity, key: string): number {
  const d = DEFAULTS[entity]
  const map: Record<string, number | null | undefined> = {
    vat_pct: d.tax.vatPct, turnover_tax_pct: d.tax.turnoverTaxPct, model_tax_load_pct: d.turnoverTaxForModelPct,
    manager_pct: d.percents.manager, realization_pct: d.percents.realization, partner_pct: d.percents.partner,
    partner_known_pct: d.partnerKnownPct, acquiring_pct: d.percents.acquiring ?? 0, other_pct: d.percents.other,
    deferral_annual_pct: 0,
    measure_per_visit: d.measure?.perVisit, measure_per_km_mkad: d.measure?.perKmOutsideMkad, measure_conversion: d.measure?.conversion,
    drawing_per_shower: d.drawing?.shower, drawing_per_mirror: d.drawing?.mirror, drawing_per_mirror_frame: d.drawing?.mirror_frame,
    drawing_per_loft_min: d.drawing?.loft, drawing_per_loft_max: d.drawingLoftMax,
    install_per_glass: d.installPerGlass,
    delivery_moscow: d.deliveryPerOrder?.moscow, delivery_region: d.deliveryPerOrder?.region,
    margin_target: d.margin.target.product, margin_target_install: d.margin.target.install,
    margin_target_delivery: d.margin.target.delivery, margin_min: d.margin.min, margin_floor: d.margin.floor,
    defect_pct: d.defectPct,
    client_delivery_mkad: d.clientDelivery?.insideMkad, client_delivery_30km: d.clientDelivery?.upTo30km,
    client_delivery_per_km: d.clientDelivery?.perKmOver30,
  }
  return Number(map[key] ?? 0)
}

// rows = null — справочник не прочитался: все ставки заводские, и все в missing.
export function smetaRatesFromRows(entity: Entity, rows: SmetaRateRow[] | null | undefined): { rates: SmetaRates; missing: string[]; asOf: string | null } {
  const got = new Map<string, number>()
  let asOf: string | null = null
  for (const r of rows ?? []) {
    if (r.entity !== entity) continue
    const v = Number(r.value)
    if (r.value !== null && r.value !== '' && Number.isFinite(v) && v >= 0) got.set(r.key, v)
    const at = r.updated_at?.slice(0, 10) ?? null
    if (at && (!asOf || at > asOf)) asOf = at
  }
  const missing: string[] = []
  const pick = (key: string) => {
    const v = got.get(key)
    if (v !== undefined) return v
    missing.push(key)
    return defaultOf(entity, key)
  }
  const base = DEFAULTS[entity]
  const vatPct = pick('vat_pct')
  const rates: SmetaRates = {
    asOf: asOf ?? base.asOf,
    tax: { vatPct, inputVatDeductible: entity === 'ooo', turnoverTaxPct: pick('turnover_tax_pct') },
    percents: entity === 'ip'
      ? { manager: pick('manager_pct'), realization: pick('realization_pct'), partner: pick('partner_pct'), acquiring: pick('acquiring_pct'), other: pick('other_pct') }
      : { manager: pick('manager_pct'), acquiring: pick('acquiring_pct') },
    partnerKnownPct: entity === 'ip' ? pick('partner_known_pct') : null,
    margin: {
      target: { product: pick('margin_target'), install: pick('margin_target_install'), delivery: pick('margin_target_delivery') },
      min: pick('margin_min'), floor: pick('margin_floor'),
    },
    measure: entity === 'ip' ? { perVisit: pick('measure_per_visit'), perKmOutsideMkad: pick('measure_per_km_mkad'), conversion: pick('measure_conversion') } : null,
    drawing: entity === 'ip' ? { shower: pick('drawing_per_shower'), mirror: pick('drawing_per_mirror'), mirror_frame: pick('drawing_per_mirror_frame'), loft: pick('drawing_per_loft_min') } : null,
    drawingLoftMax: entity === 'ip' ? pick('drawing_per_loft_max') : null,
    installPerGlass: entity === 'ip' ? pick('install_per_glass') : null,
    deliveryPerOrder: entity === 'ip' ? { moscow: pick('delivery_moscow'), region: pick('delivery_region') } : null,
    turnoverTaxForModelPct: entity === 'ooo' ? pick('model_tax_load_pct') : null,
    defectPct: pick('defect_pct'),
    clientDelivery: entity === 'ooo'
      ? { insideMkad: pick('client_delivery_mkad'), upTo30km: pick('client_delivery_30km'), perKmOver30: pick('client_delivery_per_km') }
      : null,
  }
  return { rates, missing, asOf }
}

// Проверка правки: значение и связь порогов маржи. Возвращает текст ошибки или null.
export function validateSmetaRate(entity: Entity, key: string, value: number, current: Map<string, number>): string | null {
  if (!SMETA_KEYS[entity].includes(key)) return `Неизвестная ставка ${key}`
  if (!Number.isFinite(value) || value < 0) return 'Нужно число не меньше нуля'
  if (key.endsWith('_pct') && value >= 100) return 'Процент должен быть меньше 100'
  if (key === 'measure_conversion' && (value <= 0 || value > 1)) return 'Конверсия — доля от 0 до 1, например 0,8'
  const lo = key === 'drawing_per_loft_min' ? value : current.get('drawing_per_loft_min')
  const hi = key === 'drawing_per_loft_max' ? value : current.get('drawing_per_loft_max')
  if (lo != null && hi != null && lo > hi) return `Чертёж лофта: нижняя граница (${lo} ₽) выше верхней (${hi} ₽)`
  const m = (k: string) => k === key ? value : current.get(k)
  const floor = m('margin_floor'), min = m('margin_min'), target = m('margin_target')
  if (floor != null && min != null && floor > min) return `Пол маржи (${floor}%) выше минимума (${min}%)`
  if (min != null && target != null && min > target) return `Минимум маржи (${min}%) выше цели (${target}%)`
  return null
}

export async function loadSmetaRates(sb: SupabaseClient, entity: Entity) {
  const { data, error } = await sb.from('smeta_rates').select('entity, key, value, updated_at').eq('entity', entity)
  return smetaRatesFromRows(entity, error ? null : (data as SmetaRateRow[] | null))
}
