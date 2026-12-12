import type { SiteEntry } from './sites'
import { addDays } from './traffic'

// Сквозная цепочка сайта за окно: расход → визиты → обращения на сайте → заявки в CRM → итог.
// Считает из строк marketing_daily_stats; той же функцией замораживается «точка» (marketing_snapshots).

export type DailyRow = { date: string; kind: string; key: string; metrics: Record<string, number> }

export type Funnel = {
  from: string
  to: string
  // null — звено не собирается (нет токена расхода, у сайта нет такой цели)
  spend: number | null
  visits: number
  search: number
  adVisits: number
  directVisits: number
  otherVisits: number
  lead: number | null
  phone: number | null
  messenger: number | null
  contacts: number
  contactsAd: number
  crm: number
  crmPaid: number
  // Из заявок с рекламы: текущий этап: замер и дальше (зона 2+), производство или «Успешно» (не платёж), «Успешно», «Провал»
  paidMeasure: number
  paidDeal: number
  paidWon: number
  paidLost: number
  won: number
  lost: number
  open: number
}

export type FunnelKey = Exclude<keyof Funnel, 'from' | 'to'>

export const FUNNEL_LINES: { key: FunnelKey; label: string; sub?: boolean; money?: boolean }[] = [
  { key: 'spend', label: 'Расход Директа, ₽', money: true },
  { key: 'visits', label: 'Визиты' },
  { key: 'search', label: 'из поиска', sub: true },
  { key: 'adVisits', label: 'с рекламы', sub: true },
  { key: 'directVisits', label: 'прямые заходы', sub: true },
  { key: 'otherVisits', label: 'ссылки, мессенджеры, прочее', sub: true },
  { key: 'contacts', label: 'Обращения на сайте' },
  { key: 'lead', label: 'заявка через форму', sub: true },
  { key: 'phone', label: 'клик по телефону', sub: true },
  { key: 'messenger', label: 'клик в мессенджер', sub: true },
  { key: 'contactsAd', label: 'из них с рекламы', sub: true },
  { key: 'crm', label: 'Заявки в amoCRM' },
  { key: 'crmPaid', label: 'с рекламы (по меткам)', sub: true },
  { key: 'paidMeasure', label: 'с рекламы — дошли до замера', sub: true },
  { key: 'paidDeal', label: 'с рекламы — производство / успешно по этапу', sub: true },
  { key: 'won', label: 'Успешно' },
  { key: 'lost', label: 'Провал' },
  { key: 'open', label: 'В работе' },
]

export function buildFunnel(rows: DailyRow[], site: Pick<SiteEntry, 'slug' | 'channels'>, from: string, to: string): Funnel {
  const inWindow = rows.filter((r) => r.date >= from && r.date <= to)
  const siteRows = inWindow.filter((r) => r.kind === 'site' && r.key === site.slug)
  const crmRows = inWindow.filter((r) => r.kind === 'channel' && (site.channels as string[]).includes(r.key))
  const sum = (rs: DailyRow[], k: string) => rs.reduce((n, r) => n + (r.metrics[k] ?? 0), 0)
  const has = (k: string) => siteRows.some((r) => k in r.metrics)
  const opt = (k: string) => (has(k) ? sum(siteRows, k) : null)

  const visits = sum(siteRows, 'visits')
  const search = sum(siteRows, 'yandex') + sum(siteRows, 'google') + sum(siteRows, 'otherSearch')
  const adVisits = sum(siteRows, 'ad')
  const directVisits = sum(siteRows, 'direct')
  const lead = opt('lead')
  const phone = opt('phone')
  const messenger = opt('messenger')
  const spend = opt('spend')
  return {
    from,
    to,
    spend: spend === null ? null : Math.round(spend * 100) / 100,
    visits,
    search,
    adVisits,
    directVisits,
    // Остаток — вычитанием: разбивка визитов всегда сходится с итогом
    otherVisits: visits - search - adVisits - directVisits,
    lead,
    phone,
    messenger,
    contacts: (lead ?? 0) + (phone ?? 0) + (messenger ?? 0),
    contactsAd: sum(siteRows, 'lead_ad') + sum(siteRows, 'phone_ad') + sum(siteRows, 'messenger_ad'),
    crm: sum(crmRows, 'total'),
    crmPaid: sum(crmRows, 'paid'),
    paidMeasure: sum(crmRows, 'paidMeasure'),
    paidDeal: sum(crmRows, 'paidDeal'),
    paidWon: sum(crmRows, 'paidWon'),
    paidLost: sum(crmRows, 'paidLost'),
    won: sum(crmRows, 'won'),
    lost: sum(crmRows, 'lost'),
    open: sum(crmRows, 'open'),
  }
}

// Окно из n полных дней, кончающееся вчера (сегодняшние цифры Метрика ещё доуточняет).
export function lastDays(today: string, n: number): { from: string; to: string } {
  const to = addDays(today, -1)
  return { from: addDays(to, -(n - 1)), to }
}

export function windowDays(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1
}

// Доля «часть из целого» в процентах с одним знаком; от нуля доли нет.
export function share(part: number, whole: number): number | null {
  if (!whole) return null
  return Math.round((part / whole) * 1000) / 10
}

// Цена единицы: расход ÷ количество; без расхода или без единиц цены нет.
export function unitCost(spend: number | null, count: number): number | null {
  if (spend === null || !count) return null
  return Math.round(spend / count)
}

// Стоимость по рекламе: расход Директа на каждое звено цепочки заявок с меткой.
// null — расхода нет (не подключён) или звено пустое: «—», а не ноль и не бесконечность.
export type AdCost = { key: string; label: string; count: number; cost: number | null }

export function adCosts(f: Pick<Funnel, 'spend' | 'adVisits' | 'contactsAd' | 'crmPaid' | 'paidMeasure' | 'paidDeal'>): AdCost[] {
  const line = (key: string, label: string, count: number): AdCost => ({ key, label, count, cost: unitCost(f.spend, count) })
  return [
    line('visit', 'визит с рекламы', f.adVisits),
    line('contact', 'обращение на сайте с рекламы', f.contactsAd),
    line('lead', 'заявка в amoCRM с рекламы', f.crmPaid),
    line('measure', 'заявка, дошедшая до замера', f.paidMeasure),
    line('deal', 'сделка в производстве или «Успешно» по amoCRM', f.paidDeal),
  ]
}
