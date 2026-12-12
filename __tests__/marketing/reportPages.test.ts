import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  role: 'admin',
  tables: [] as string[],
  requireMarketing: vi.fn(),
}))

vi.mock('@/lib/getRole', () => ({
  getRole: async () => mocks.role,
  isOwnerRole: (role: string) => role === 'admin',
}))
vi.mock('@/app/marketing/MarketingTabs', () => ({
  requireMarketing: mocks.requireMarketing,
  MarketingTabs: () => null,
}))
vi.mock('@/app/marketing/avito/DailyChart', () => ({ DailyChart: () => null }))
vi.mock('@/app/marketing/funnel/SnapshotForm', () => ({ SnapshotForm: () => null }))
vi.mock('@/lib/marketing/metrikaToken', () => ({
  getDirectSpendToken: async () => null,
  directAuthorizeUrl: () => '#',
}))
vi.mock('@/app/marketing/funnel/data', () => ({
  loadDailyRows: async (_site: unknown, from: string) => ({
    rows: [
      { date: from, kind: 'site', key: 'zerkala', metrics: { visits: 10, ad: 10, lead: 1, spend: 500 } },
      { date: from, kind: 'channel', key: 'zerkala', metrics: { total: 1, paid: 1, paidDeal: 1 } },
    ],
    error: null,
  }),
}))
vi.mock('@/lib/supabase-service', () => ({
  createServiceClient: () => ({
    from(table: string) {
      mocks.tables.push(table)
      const fixture: Record<string, unknown[]> = {
        avito_item_stats: [{ item_id: 11, date: '2026-12-01', uniq_views: 1, uniq_contacts: 1, uniq_favorites: 0 }],
        avito_items: [{ item_id: 11, title: 'Первое' }, { item_id: 12, title: 'Второе' }],
        b2b_inquiries: [{ avito_item_id: 11, b2b_order_id: 5 }, { avito_item_id: 12, b2b_order_id: 5 }],
        b2b_orders: [{ id: 5, total_after_discount: 10000 }],
        marketing_snapshots: [],
      }
      const result = () => Promise.resolve({ data: fixture[table], error: null })
      const query = {
        select: () => query,
        eq: () => query,
        gte: () => query,
        lte: () => query,
        not: () => query,
        in: () => query,
        order: () => query,
        then: (resolve: (value: unknown) => unknown) => result().then(resolve),
      }
      return query
    },
  }),
}))

import AvitoStatsPage from '@/app/marketing/avito/page'
import FunnelPage from '@/app/marketing/funnel/page'

describe('Маркетинговые отчёты на тестовых данных', () => {
  it('владелец видит один заказ в итоге, обе связи и стоимость отдельно от оплат', async () => {
    mocks.role = 'admin'
    const html = renderToStaticMarkup(await AvitoStatsPage({ searchParams: Promise.resolve({}) }))
    expect(html).toContain('Привязанных уникальных заказов — 1')
    expect(html).toContain('по стоимости заказов, не по оплатам')
    expect(html).toContain('Стоимость заказов')
    expect(html).toContain('Первое')
    expect(html).toContain('Второе')
    expect(html).not.toContain('20\u00a0000')
  })

  it('SEO видит количество, но не стоимость заказа', async () => {
    mocks.role = 'seo'
    const html = renderToStaticMarkup(await AvitoStatsPage({ searchParams: Promise.resolve({}) }))
    expect(html).toContain('Привязанных уникальных заказов — 1')
    expect(html).not.toContain('Стоимость заказов')
    expect(html).not.toContain('10\u00a0000')
  })

  it('воронка явно сообщает покрытие amoCRM, а этап не маскируется под оплату', async () => {
    mocks.role = 'seo'
    mocks.tables.length = 0
    const html = renderToStaticMarkup(await FunnelPage({ searchParams: Promise.resolve({}) }))
    expect(html).toContain('Заявки в amoCRM')
    expect(html).toContain('Заявки, записанные только в M‑Glass App, и фактические оплаты в этот отчёт не входят')
    expect(html).toContain('производство / успешно')
    expect(html).not.toContain('сделка с оплатой')
    expect(mocks.tables).toEqual(['marketing_snapshots'])
  })
})
