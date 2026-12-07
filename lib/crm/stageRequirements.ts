// CRM 20.7: без чего сделку нельзя двигать дальше. Правило действует на этапе-пороге и на
// всех следующих по порядку воронки, включая «Успешно реализовано». Этапы-парковки
// («Долгострой», «Отложенный спрос») ничего не требуют: туда кладут сделку, которая ждёт.
// Источник обязателен уже при создании сделки (parseNewDeal), здесь не повторяется.

import { WON_STAGE } from '@/lib/crm/appDeals'

export type DealFields = { product: string | null; address: string | null; price: number | string | null }

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim()

const RULES: { from: string; label: string; ok: (d: DealFields) => boolean }[] = [
  { from: 'разговор состоялся', label: 'изделие', ok: d => !!d.product?.trim() },
  { from: 'замер назначен', label: 'адрес объекта', ok: d => !!d.address?.trim() },
  { from: 'кп отправлено', label: 'бюджет', ok: d => Number(d.price ?? 0) > 0 },
]
const PARKING = new Set(['долгострой', 'отложенный спрос'])

export function missingForStage(target: string, stages: string[], deal: DealFields): string[] {
  if (PARKING.has(norm(target))) return []
  const order = stages.map(norm)
  const at = target === WON_STAGE ? Infinity : order.indexOf(norm(target))
  if (at < 0) return []
  return RULES.filter(r => {
    const from = order.indexOf(r.from)
    return from >= 0 && at >= from && !r.ok(deal)
  }).map(r => r.label)
}

export function missingMessage(missing: string[]): string {
  return `Чтобы перейти на этот этап, заполните в карточке сделки: ${missing.join(', ')}`
}
