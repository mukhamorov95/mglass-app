import type { CostLine } from './estimate'
import { measurePerSale, RETAIL_KIND_LABEL, type RetailKind, type SmetaRates } from './rates'

// Состав розничного изделия → строки сметы ИП. Стекло ИП покупает у ООО по B2B-прайсу −20%
// с НДС 22%, который ИП не вычитает, — это затрата целиком. Монтаж и доставка — свои группы
// со своей целью маржи (владелец 07.12.2026). Замер — на проданное изделие, с конверсией;
// по области — плюс километры от МКАД (владелец 08.12.2026).

export type RetailInput = {
  kind: RetailKind
  materials: { key: string; label: string; amount: number }[]   // стекло, фурнитура, рама, комплектующие
  glassCount?: number        // стёкол — монтаж душевой за стекло
  orderItems?: number        // изделий в заказе — делят доставку и замер
  zone?: 'moscow' | 'region'
  kmOutsideMkad?: number     // для замера по области
  loftDrawing?: number       // чертёж лофта в диапазоне 3 000–5 000; по умолчанию — верх диапазона
  withMeasure?: boolean      // по умолчанию — да
  withInstall?: boolean      // по умолчанию — да
  withDelivery?: boolean     // по умолчанию — да
}

export function retailCostLines(s: RetailInput, rates: SmetaRates): { lines: CostLine[]; missing: string[] } {
  const missing: string[] = []
  const items = Math.max(1, Math.floor(s.orderItems ?? 1))
  const lines: CostLine[] = s.materials.map(m => ({ key: m.key, label: m.label, amount: m.amount }))

  const drawing = s.kind === 'loft'
    ? Math.min(Math.max(s.loftDrawing ?? rates.drawingLoftMax ?? rates.drawing?.loft ?? 0, rates.drawing?.loft ?? 0), rates.drawingLoftMax ?? Infinity)
    : rates.drawing?.[s.kind]
  if (drawing) lines.push({ key: 'drawing', label: 'Чертёж конструктора', amount: drawing, how: RETAIL_KIND_LABEL[s.kind] })
  else missing.push(`чертёж (${RETAIL_KIND_LABEL[s.kind]})`)

  if (s.withMeasure !== false) {
    const km = s.zone === 'region' ? s.kmOutsideMkad ?? 0 : 0
    const measure = measurePerSale(rates.measure, km)
    if (measure != null) {
      if (s.zone === 'region' && s.kmOutsideMkad == null) missing.push('км от МКАД для замера')
      lines.push({ key: 'measure', label: 'Замер на проданное изделие', amount: Math.round(measure / items),
        how: `(${rates.measure!.perVisit}${km > 0 ? ` + ${rates.measure!.perKmOutsideMkad} × ${km} км` : ''}) / ${rates.measure!.conversion}${items > 1 ? ` / ${items} изд.` : ''}` })
    } else missing.push('замер')
  }

  if (s.withInstall !== false) {
    // Ставка монтажа есть только у душевой (за стекло); у зеркал и лофта её ещё нет.
    if (s.kind === 'shower' && rates.installPerGlass != null && s.glassCount) {
      lines.push({ key: 'install', label: 'Монтаж', group: 'install',
        amount: rates.installPerGlass * s.glassCount, how: `${rates.installPerGlass} ₽ × ${s.glassCount} ст.` })
    } else missing.push(`монтаж (${RETAIL_KIND_LABEL[s.kind]})`)
  }

  if (s.withDelivery !== false) {
    const d = rates.deliveryPerOrder?.[s.zone ?? 'moscow']
    if (d != null) lines.push({ key: 'delivery', label: 'Доставка', group: 'delivery', amount: Math.round(d / items),
      how: items > 1 ? `${d} ₽ / ${items} изд.` : undefined })
    else missing.push('доставка')
  }
  return { lines: lines.filter(l => l.amount > 0), missing }
}

// Душевая — частный случай: стекло и фурнитура.
export type ShowerInput = Omit<RetailInput, 'kind' | 'materials'> & { glass: number; hardware: number; glassCount: number }
export function showerCostLines(s: ShowerInput, rates: SmetaRates): { lines: CostLine[]; missing: string[] } {
  const { glass, hardware, ...rest } = s
  return retailCostLines({ ...rest, kind: 'shower', materials: [
    { key: 'glass', label: 'Стекло (от ООО, НДС без вычета)', amount: glass },
    { key: 'hardware', label: 'Фурнитура', amount: hardware },
  ] }, rates)
}
