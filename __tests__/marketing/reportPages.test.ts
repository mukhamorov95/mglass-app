import { renderToStaticMarkup } from 'react-dom/server'
import { addDays, todayMoscow } from '@/lib/marketing/traffic'
import { describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  role: 'admin',
  tables: [] as string[],
  operations: [] as { table: string; op: string; args: unknown[] }[],
  requireMarketing: vi.fn(),
  intake: 'normal' as 'normal' | 'error' | 'limit',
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
vi.mock('server-only', () => ({}))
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
        marketing_daily_stats: [
          { date: addDays(todayMoscow(), -1), kind: 'site', key: 'zerkala', metrics: { visits: 10, ad: 10, lead: 1, spend: 500 } },
          { date: addDays(todayMoscow(), -1), kind: 'channel', key: 'zerkala', metrics: { total: 1, paid: 1, paidDeal: 1 } },
        ],
        site_leads: [
          { source: 'site-zerkala', deal_id: 7, deal: { system_of_record: 'app' } },
          { source: 'widget-zerkala', deal_id: 7, deal: { system_of_record: 'app' } },
          { source: 'widget-zerkala', deal_id: null, deal: null },
        ],
      }
      const result = () => {
        if (table === 'site_leads' && mocks.intake === 'error') {
          return Promise.resolve({ data: null, error: { message: 'do not expose' } })
        }
        const data = table === 'site_leads' && mocks.intake === 'limit'
          ? Array(501).fill(fixture.site_leads[0])
          : fixture[table]
        return Promise.resolve({ data, error: null })
      }
      const query = {
        ...Object.fromEntries(['select', 'eq', 'gte', 'lte', 'lt', 'returns', 'limit', 'range', 'not', 'in', 'order'].map(op =>
          [op, (...args: unknown[]) => { mocks.operations.push({ table, op, args }); return query }],
        )),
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

  it('воронка разделяет обращения M-Glass App и этапы amoCRM; читает только поля связей', async () => {
    mocks.role = 'seo'
    mocks.tables.length = 0
    mocks.operations.length = 0
    const html = renderToStaticMarkup(await FunnelPage({ searchParams: Promise.resolve({}) }))
    expect(html).toContain('Заявки в amoCRM')
    expect(html).toContain('Записи M‑Glass App показаны отдельно ниже. Фактических оплат в отчёте нет.')
    expect(html).toContain('производство / успешно')
    expect(html).not.toContain('сделка с оплатой')
    expect(html).toContain('Заявки сайта в M‑Glass App')
    expect(html).toMatch(/Итого по сайту<[^>]+><[^>]+>3<[^>]+><[^>]+>1<[^>]+><[^>]+>1/)
    expect(mocks.tables).toEqual(['marketing_snapshots', 'marketing_daily_stats', 'site_leads', 'marketing_daily_stats'])
    const query = Object.fromEntries(mocks.operations.filter(({ table }) => table === 'site_leads').map(({ op, args }) => [op, args]))
    expect(query).toMatchObject({
      select: ['source,deal_id,deal:deals!site_leads_deal_id_fkey(system_of_record)'],
      in: ['source', ['site-zerkala', 'widget-zerkala']],
      gte: ['created_at', `${addDays(todayMoscow(), -30)}T00:00:00+03:00`],
      lt: ['created_at', `${todayMoscow()}T00:00:00+03:00`],
      limit: [501],
    })
  })

  it('ошибка или лимит приёма не показывается как нулевой или полный итог', async () => {
    try {
      mocks.intake = 'error'
      const errorHtml = renderToStaticMarkup(await FunnelPage({ searchParams: Promise.resolve({}) }))
      expect(errorHtml).toContain('Данные M‑Glass App не прочитались')
      expect(errorHtml).not.toContain('Итого по сайту')
      expect(errorHtml).not.toContain('do not expose')
      mocks.intake = 'limit'
      const limitHtml = renderToStaticMarkup(await FunnelPage({ searchParams: Promise.resolve({}) }))
      expect(limitHtml).toContain('Больше 500 записей')
      expect(limitHtml).not.toContain('Итого по сайту')
    } finally {
      mocks.intake = 'normal'
    }
  })

  it('без доступа к маркетингу не читает ни одного источника', async () => {
    mocks.tables.length = 0
    mocks.requireMarketing.mockRejectedValueOnce(new Error('redirect'))
    await expect(FunnelPage({ searchParams: Promise.resolve({}) })).rejects.toThrow('redirect')
    expect(mocks.tables).toEqual([])
  })
})
