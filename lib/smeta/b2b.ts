import type { CostLine } from './estimate'

// Состав B2B-заказа → строки сметы. Берёт сохранённые позиции калькулятора (b2b_orders.items)
// как есть: суммы «как платим», с НДС поставщика.
//
// Входной НДС — только у стекла, изделий производства и подрядчиков с НДС (триплекс). Закалка и
// фацет — подрядчики без НДС (владелец 08.12.2026), доставка на закалку и упаковка — без НДС.
// Кромка, вырезы, матовка, пескоструй, чертежи — свой цех на окладе (владелец 26.11 и 08.12.2026):
// видны в смете, в переменные не входят. Экономика заказа (lib/unitEconomics.ts) вычитает НДС
// с закалки, а калькулятор (calcItem) — со всей себестоимости и включает кромку: ошибки B1 и B2.

type Item = Record<string, unknown>

// Услуги, которые делает свой цех на окладе (владелец 08.12.2026): вырезы, матовка, пескоструй,
// отрисовка и оцифровка чертежей, макеты. Их себестоимость в справочнике услуг — видна, но не переменная.
// Надбавки за сложную форму (тип «percent») себестоимости не имеют: это время сотрудника на окладе.
const OWN_SERVICE = /^(вырез|матовка|пескоструй|отрисовка|оцифровка|разработка макета)/i
export const isOwnService = (name: unknown) => OWN_SERVICE.test(String(name ?? '').trim())
const n = (x: unknown) => Number(x) || 0

export function b2bCostLines(items: Item[], extra: { clientDelivery?: number | null } = {}): CostLine[] {
  let product = 0, material = 0, tempering = 0, facet = 0, services = 0, transport = 0, packaging = 0, edge = 0, ownServices = 0
  for (const it of items) {
    if (String(it.category ?? '') === 'изделие') product += n(it.costMaterial)
    else material += n(it.costMaterial)
    tempering += n(it.costTempering)
    const svc = Array.isArray(it.services) ? it.services as Item[] : []
    services += svc.filter(x => !isOwnService(x.name)).reduce((s, x) => s + n(x.costPrice), 0) + n(it.costTriplex)
    facet += n(it.costFacet)
    ownServices += svc.filter(x => isOwnService(x.name)).reduce((s, x) => s + n(x.costPrice), 0)
    transport += n(it.costTransport)
    packaging += n(it.costPackaging)
    edge += n(it.costEdge)
  }
  const lines: CostLine[] = [
    { key: 'product', label: 'Изделия производства', amount: product, inputVat: true },
    { key: 'material', label: 'Материал', amount: material, inputVat: true },
    { key: 'tempering', label: 'Закалка (подрядчик без НДС)', amount: tempering, inputVat: false },
    { key: 'facet', label: 'Фацет (подрядчик без НДС)', amount: facet, inputVat: false },
    { key: 'services', label: 'Подрядные услуги (триплекс)', amount: services, inputVat: true },
    { key: 'transport', label: 'Доставка на закалку', amount: transport, inputVat: false },
    { key: 'packaging', label: 'Упаковка', amount: packaging, inputVat: false },
    { key: 'edge', label: 'Кромка (цех на окладе)', amount: edge, own: true },
    { key: 'own_services', label: 'Вырезы, матовка, пескоструй, чертежи (цех на окладе)', amount: ownServices, own: true },
  ]
  if (n(extra.clientDelivery) > 0) {
    lines.push({ key: 'client_delivery', label: 'Доставка клиенту', group: 'delivery', amount: n(extra.clientDelivery), inputVat: false })
  }
  return lines.filter(l => l.amount > 0)
}

// Доставка клиенту B2B — черновик зон по Москве (08.12.2026, ждёт утверждения владельца):
// внутри МКАД, до 30 км от МКАД, дальше — плюс ₽ за км. Возим сами только крупные заказы.
export type B2BDeliveryRates = { insideMkad: number; upTo30km: number; perKmOver30: number }
export function b2bClientDelivery(r: B2BDeliveryRates, kmOutsideMkad: number): number {
  const km = Math.max(0, kmOutsideMkad)
  if (km === 0) return r.insideMkad
  return Math.round(r.upTo30km + Math.max(0, km - 30) * r.perKmOver30)
}
