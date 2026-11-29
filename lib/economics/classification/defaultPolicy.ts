import type { CostPolicy } from './policy'

// Природа каждой строки сохранённой себестоимости и её налоговый режим. Здесь только
// поведение и ставка НДС — ни одной закупочной цены и ни одной нормы: репозиторий публичный.
// Рублёвые ориентиры владельца (например цена покраски рамы) в код не переносятся: вместо
// ориентира берётся сумма, сохранённая в позиции, и об этой замене сообщается строкой ниже.
// Источник правил: владелец, дополнение 26.11.2026 (налоговые режимы); документами не сверено
export const DEFAULT_COST_POLICY: CostPolicy = {
  id: 'cost-policy', version: 1,
  rules: [
    { op: 'material', behaviour: 'direct', vat: { kind: 'rate', rate: 22, status: 'owner' } },
    { op: 'frame_metal', behaviour: 'direct', vat: { kind: 'from_document', status: 'owner' } },
    { op: 'frame_cutting', behaviour: 'direct', vat: { kind: 'none', status: 'owner' } },
    { op: 'frame_paint', behaviour: 'direct', vat: { kind: 'none', status: 'owner' } },
    { op: 'tempering', behaviour: 'direct', vat: { kind: 'none', status: 'owner' } },
    { op: 'packaging', behaviour: 'direct', vat: { kind: 'none', status: 'owner' } },
    { op: 'components', label: 'LED|лента', behaviour: 'direct', vat: { kind: 'none', status: 'owner' } },
    { op: 'components', behaviour: 'direct', vat: { kind: 'unknown' } },
    { op: 'consumables', behaviour: 'direct', vat: { kind: 'unknown' } },
    { op: 'facet', behaviour: 'direct', vat: { kind: 'unknown' } },
    { op: 'triplex', behaviour: 'direct', vat: { kind: 'unknown' } },
    { op: 'cutting', behaviour: 'own', vat: { kind: 'none', status: 'owner' } },
    { op: 'curved', behaviour: 'own', vat: { kind: 'none', status: 'owner' } },
    { op: 'edge', behaviour: 'own', vat: { kind: 'none', status: 'owner' } },
    { op: 'drilling', behaviour: 'own', vat: { kind: 'none', status: 'owner' } },
    { op: 'cutout', behaviour: 'own', vat: { kind: 'none', status: 'owner' } },
    { op: 'sandblast', behaviour: 'own', vat: { kind: 'none', status: 'owner' } },
    { op: 'design', behaviour: 'own', vat: { kind: 'none', status: 'owner' } },
    { op: 'frame_welding', behaviour: 'own', vat: { kind: 'none', status: 'owner' } },
    { op: 'assembly', behaviour: 'own', vat: { kind: 'none', status: 'owner' } },
    { op: 'transport', behaviour: 'own', vat: { kind: 'none', status: 'owner' } },
    { op: 'overhead_allowance', behaviour: 'allowance', vat: { kind: 'none', status: 'owner' } },
    { op: 'scrap_allowance', behaviour: 'allowance', vat: { kind: 'none', status: 'owner' } },
    { op: 'underlay', behaviour: 'undefined', vat: { kind: 'unknown' } },
    { op: 'complex_shape', behaviour: 'undefined', vat: { kind: 'unknown' } },
    { op: 'film', behaviour: 'undefined', vat: { kind: 'unknown' } },
    { op: 'unclassified', behaviour: 'undefined', vat: { kind: 'unknown' } },
    { op: 'rounding', behaviour: 'undefined', vat: { kind: 'unknown' } },
  ],
}

// Операции, у которых в правилах владельца стоял рублёвый ориентир за штуку. Здесь его нет,
// поэтому стоимость берётся из суммы позиции: для заказа с такой операцией это говорится прямо.
export const POLICY_BENCHMARK_ONLY: { op: string; what: string }[] = [
  { op: 'frame_paint', what: 'покраска рамы: ориентир владельца за изделие не применён, взята сумма из позиции' },
]
