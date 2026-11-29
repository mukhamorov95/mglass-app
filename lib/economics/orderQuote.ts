import { itemLines, itemsOf, type StoredItem } from './facts/items'
import { classify, type CostPolicy } from './classification/policy'
import { DEFAULT_COST_POLICY, POLICY_BENCHMARK_ONLY } from './classification/defaultPolicy'
import { plus, times, type Range } from './classification/vat'
import { billableTotal } from '@/lib/b2b/ownCostRemake'
import { reader, referenceStamp, type Reference } from './engine/reference'
import { consumption, minutesByCenter, type PartSpec, type TechProfile, type Missing } from './engine/technology'
import { itemSpecs } from './engine/fromOrder'
import { resourceRates, type AreaScenario, type LeaseScenario } from './engine/rates'
import { orderCost, margin, commissionRate, priceExVat, VAT, type OrderCost, type Margin } from './engine/cost'

// Одна функция, которой считают цену все каналы: карточка заказа (Ц2), кабинет B2B (Ц4) и,
// если владелец решит, сайт (Ц6). Второго расчёта не появляется — расходятся только входы.
// Справочники сюда передаются уже прочитанными: источник (база или локальный файл) выбирает
// вызывающий, а пропуск нормы остаётся пропуском и не превращается в ноль.

export type OrderRow = {
  id: number
  custom_number?: string | null
  total_after_discount?: number | null
  total_sale_inc_vat?: number | null
  items?: unknown
  notes?: unknown
}

export type OrderQuoteInput = {
  order: OrderRow
  tech: Reference
  finance: Reference | null
  profile?: TechProfile
  area?: AreaScenario
  leases?: LeaseScenario
  policy?: CostPolicy
  // Ставка «сколько нужно зарабатывать за час нормированного времени» (docs/economics/reports/MD_RATE.md).
  mdRatePerHour?: number | null
  // Комиссия менеджера долей от суммы с НДС. По умолчанию — одна ставка из справочника
  // (`fin.commission.pct`): кому именно она начислена, в заказе не хранится. Контрольный скрипт
  // MVP_131 брал её по имени менеджера из локального файла, поэтому у заказов других менеджеров
  // его числа ниже — это разные входы, а не расхождение расчёта.
  commission?: Range
}

export type OrderQuote = {
  orderId: number
  number: string
  profile: TechProfile
  stamp: { tech: string; finance: string | null }
  revenueExVat: number
  priceIncVat: number
  cost: OrderCost | null
  margin: Margin | null
  minutes: ReturnType<typeof minutesByCenter>
  recommended: { perHour: number; price: Range; labourHours: Range } | null
  missing: Missing[]
  moneyWhy: string | null
}

const n = (x: unknown) => Number(x) || 0

// Материал считается по справочнику только если его цена там есть: иначе он уходит в «не учтено».
const materialKeyOf = (tech: Reference) => {
  const have = new Set(tech.params.filter(p => p.key.startsWith('mat.') && p.key.endsWith('.price')).map(p => p.key))
  return (id: number | null) => (id != null && have.has(`mat.${id}.price`) ? String(id) : null)
}

export function quoteOrder(input: OrderQuoteInput): OrderQuote {
  const { order, tech, finance } = input
  const profile: TechProfile = input.profile ?? 'detailed'
  const policy = input.policy ?? DEFAULT_COST_POLICY
  const ref = reader(...[tech, ...(finance ? [finance] : [])])
  const items = itemsOf(order) as StoredItem[]
  const mk = materialKeyOf(tech)
  const specs: PartSpec[] = items.flatMap((it, i) => itemSpecs(order.id, i, it, mk))

  const classified = items.flatMap((it, i) => itemLines(order.id, i, it).map(l => classify(policy, l, n(it.quantity))))
  // Упаковочные материалы по старой ставке 120 ₽/м² в новую себестоимость не входят (MVP_131 §1):
  // труд упаковки считает движок, а материалы — пропуск, а не ноль.
  const used = classified.filter(l => l.line.op !== 'packaging')
  const direct = used.filter(l => l.rule.behaviour === 'direct' || l.rule.behaviour === 'undefined')
    .map(l => ({ label: l.line.label, cost: l.cost }))
  const directMissing: Missing[] = [
    { partKey: null, op: 'packaging', what: 'упаковочные материалы не учтены' },
    ...(used.some(l => l.rule.behaviour === 'undefined')
      ? [{ partKey: null, op: 'general' as const, what: 'строки позиции без определённой природы: диапазон от 0 до суммы' }] : []),
    ...(used.some(l => l.line.op === 'facet' || l.line.op === 'triplex')
      ? [{ partKey: null, op: 'general' as const, what: 'фацет и триплекс: сумма из позиции, закупочная цена не подтверждена' }] : []),
    ...POLICY_BENCHMARK_ONLY.filter(b => used.some(l => l.line.op === b.op))
      .map(b => ({ partKey: null, op: 'general' as const, what: b.what })),
  ]

  const priceIncVat = n(order.total_after_discount) || n(order.total_sale_inc_vat)
  const revenueExVat = billableTotal(priceIncVat, order.notes) / (1 + VAT / 100)
  const u = consumption(specs, ref, profile)
  const minutes = minutesByCenter(u)

  if (!finance) {
    return {
      orderId: order.id, number: String(order.custom_number ?? order.id), profile,
      stamp: { tech: referenceStamp(tech), finance: null },
      revenueExVat, priceIncVat, cost: null, margin: null, minutes, recommended: null,
      missing: [...u.missing, ...directMissing], moneyWhy: 'финансовый справочник не прочитан: ставки ресурсов и границы цены не считаются',
    }
  }

  const rates = resourceRates(ref, { area: input.area ?? 'current', leases: input.leases ?? 'active' })
  const k = input.commission ?? commissionRate(ref)
  const c = orderCost({ consumption: u, direct, directMissing, rates, commission: k })
  const m = margin(c, revenueExVat, k)

  const perHour = input.mdRatePerHour ?? null
  const labourHours = times(plus(...c.uses.map(x => x.labourMin)), 1 / 60)
  const recommended = perHour != null && perHour > 0 && labourHours.hi > 0
    ? { perHour, labourHours, price: priceExVat(plus(c.variable, times(labourHours, perHour)), k) }
    : null

  return {
    orderId: order.id, number: String(order.custom_number ?? order.id), profile,
    stamp: { tech: referenceStamp(tech), finance: referenceStamp(finance) },
    revenueExVat, priceIncVat, cost: c, margin: m, minutes, recommended,
    missing: c.missing, moneyWhy: null,
  }
}

// Какую границу покрывает действующая цена заказа. Границы — без НДС, поэтому выручка тоже.
export function coverageOf(q: OrderQuote): 'none' | 'variable' | 'production' | 'sustainable' {
  if (!q.cost) return 'none'
  const f = q.cost.floors
  if (q.revenueExVat >= f.sustainable.hi) return 'sustainable'
  if (q.revenueExVat >= f.production.hi) return 'production'
  if (q.revenueExVat >= f.variable.hi) return 'variable'
  return 'none'
}
