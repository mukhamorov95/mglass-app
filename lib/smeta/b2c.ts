import type { CostLine } from './estimate'
import { measurePerSale, type SmetaRates } from './rates'

// Состав розничной душевой → строки сметы ИП. Стекло ИП покупает у ООО по B2B-прайсу −20%
// с НДС 22%, который ИП не вычитает, — это затрата целиком. Монтаж и доставка — свои группы
// со своей целью маржи (владелец 07.12.2026). Замер — на проданную душевую, с конверсией.

export type ShowerInput = {
  glass: number              // ₽, стекло по внутренней цене ООО
  hardware: number           // ₽, фурнитура
  glassCount: number         // стёкол в душевой — монтаж за стекло
  orderItems?: number        // изделий в заказе — делят доставку
  zone?: 'moscow' | 'region'
  withInstall?: boolean      // по умолчанию — да
  withDelivery?: boolean     // по умолчанию — да
}

export function showerCostLines(s: ShowerInput, rates: SmetaRates): { lines: CostLine[]; missing: string[] } {
  const missing: string[] = []
  const lines: CostLine[] = [
    { key: 'glass', label: 'Стекло (от ООО, НДС без вычета)', amount: s.glass },
    { key: 'hardware', label: 'Фурнитура', amount: s.hardware },
  ]
  if (rates.drawingPerShower != null) lines.push({ key: 'drawing', label: 'Чертёж конструктора', amount: rates.drawingPerShower })
  else missing.push('чертёж')
  const measure = measurePerSale(rates.measure)
  if (measure != null) lines.push({ key: 'measure', label: 'Замер на проданную душевую', amount: measure,
    how: `${rates.measure!.perVisit} ₽ / ${rates.measure!.conversion}` })
  else missing.push('замер')
  if (s.withInstall !== false) {
    if (rates.installPerGlass != null) lines.push({ key: 'install', label: 'Монтаж', group: 'install',
      amount: rates.installPerGlass * s.glassCount, how: `${rates.installPerGlass} ₽ × ${s.glassCount} ст.` })
    else missing.push('монтаж')
  }
  if (s.withDelivery !== false) {
    const d = rates.deliveryPerOrder?.[s.zone ?? 'moscow']
    const items = Math.max(1, Math.floor(s.orderItems ?? 1))
    if (d != null) lines.push({ key: 'delivery', label: 'Доставка', group: 'delivery', amount: Math.round(d / items),
      how: items > 1 ? `${d} ₽ / ${items} изд.` : undefined })
    else missing.push('доставка')
  }
  return { lines: lines.filter(l => l.amount > 0), missing }
}
