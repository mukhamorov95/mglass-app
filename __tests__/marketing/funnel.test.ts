import { describe, expect, it } from 'vitest'
import { adCosts, buildFunnel, FUNNEL_LINES, lastDays, share, unitCost, windowDays, type DailyRow } from '@/lib/marketing/funnel'

const site = { slug: 'zerkala', channels: ['zerkala' as const] }
const day = (date: string, kind: string, key: string, metrics: Record<string, number>): DailyRow => ({ date, kind, key, metrics })

describe('сквозная цепочка сайта', () => {
  const rows = [
    day('2026-12-01', 'site', 'zerkala', { visits: 10, yandex: 3, google: 2, ad: 1, direct: 3, referral: 1, lead: 1, lead_ad: 0, phone: 2, phone_ad: 1, spend: 0 }),
    day('2026-12-02', 'site', 'zerkala', { visits: 6, yandex: 1, ad: 4, direct: 1, lead: 1, lead_ad: 1, phone: 0, phone_ad: 0, spend: 1500 }),
    day('2026-12-03', 'site', 'zerkala', { visits: 99, yandex: 99, lead: 9, phone: 9, spend: 9999 }),
    day('2026-12-01', 'site', 'pro', { visits: 50 }),
    day('2026-12-02', 'channel', 'zerkala', { total: 2, paid: 1, open: 1, won: 1, lost: 0, paidMeasure: 1, paidDeal: 1, paidWon: 1, paidLost: 0 }),
    day('2026-12-02', 'channel', 'envybox', { total: 7, paid: 0, open: 7, won: 0, lost: 0 }),
  ]

  it('складывает только свой сайт, свои каналы и своё окно', () => {
    const f = buildFunnel(rows, site, '2026-12-01', '2026-12-02')
    expect(f).toMatchObject({ visits: 16, search: 6, adVisits: 5, directVisits: 4, otherVisits: 1, spend: 1500, crm: 2, crmPaid: 1, won: 1, open: 1 })
    expect(f.search + f.adVisits + f.directVisits + f.otherVisits).toBe(f.visits)
  })

  it('обращения — сумма собираемых целей; несобираемая цель — «нет», а не ноль', () => {
    const f = buildFunnel(rows, site, '2026-12-01', '2026-12-02')
    expect(f).toMatchObject({ lead: 2, phone: 2, messenger: null, contacts: 4, contactsAd: 2 })
  })

  it('без расхода в строках расход «не подключён»', () => {
    const f = buildFunnel([day('2026-12-01', 'site', 'zerkala', { visits: 1 })], site, '2026-12-01', '2026-12-01')
    expect(f.spend).toBeNull()
    expect(f.lead).toBeNull()
  })

  it('окно до вчера, длина окна, доля и цена', () => {
    expect(lastDays('2026-12-08', 30)).toEqual({ from: '2026-11-08', to: '2026-12-07' })
    expect(windowDays('2026-11-08', '2026-12-07')).toBe(30)
    expect(share(6, 140)).toBe(4.3)
    expect(share(1, 0)).toBeNull()
    expect(unitCost(15000, 7)).toBe(2143)
    expect(unitCost(null, 3)).toBeNull()
    expect(unitCost(15000, 0)).toBeNull()
  })

  it('подписи отделяют покрытие amoCRM и этап сделки от факта оплаты', () => {
    const f = buildFunnel(rows, site, '2026-12-01', '2026-12-02')
    expect(FUNNEL_LINES.find((x) => x.key === 'crm')?.label).toBe('Заявки в amoCRM')
    expect(FUNNEL_LINES.find((x) => x.key === 'paidDeal')?.label).toMatch(/производство.*по этапу/i)
    expect(adCosts(f).find((x) => x.key === 'deal')).toMatchObject({
      label: 'сделка в производстве или «Успешно» по amoCRM',
      count: 1,
    })
  })

  it('стоимость по рекламе: расход на каждое звено; пустое звено и нет расхода — «—»', () => {
    const f = buildFunnel(rows, site, '2026-12-01', '2026-12-02')
    expect(f).toMatchObject({ paidMeasure: 1, paidDeal: 1, paidWon: 1, paidLost: 0 })
    const c = Object.fromEntries(adCosts(f).map((x) => [x.key, x.cost]))
    expect(c).toEqual({ visit: 300, contact: 750, lead: 1500, measure: 1500, deal: 1500 })
    expect(adCosts({ ...f, paidDeal: 0 }).find((x) => x.key === 'deal')?.cost).toBeNull()
    expect(adCosts({ ...f, spend: null }).every((x) => x.cost === null)).toBe(true)
  })
})
