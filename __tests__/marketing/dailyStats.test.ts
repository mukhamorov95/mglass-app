import { describe, expect, it } from 'vitest'
import { channelRows, pageRows, siteRows, withGoals, withSpend } from '@/lib/marketing/dailyStats'

describe('снимок дня для утреннего разбора', () => {
  it('визиты сайта складываются по дням и источникам', () => {
    const rows = siteRows('zerkala', [
      { date: '2026-12-06', source: 'organic', engine: 'yandex', visits: 5, pageviews: 9 },
      { date: '2026-12-06', source: 'organic', engine: 'google', visits: 2, pageviews: 2 },
      { date: '2026-12-07', source: 'direct', engine: '', visits: 1, pageviews: 1 },
    ])
    expect(rows).toHaveLength(2)
    const d6 = rows.find((r) => r.date === '2026-12-06')!
    expect(d6.metrics).toMatchObject({ visits: 7, pageviews: 11, yandex: 5, google: 2, direct: 0 })
    expect(d6.key).toBe('zerkala')
  })

  it('страницы без входов не пишутся', () => {
    const rows = pageRows('zerkala', [
      { date: '2026-12-06', path: '/zerkala-s-podsvetkoj', visits: 3 },
      { date: '2026-12-06', path: '/', visits: 0 },
    ])
    expect(rows).toEqual([{ date: '2026-12-06', kind: 'page', key: 'zerkala|/zerkala-s-podsvetkoj', metrics: { searchVisits: 3 } }])
  })

  it('заявки по каналу и дню по Москве, со статусом', () => {
    const base = { name: 'x', pipeline_id: 1, custom_fields_values: null }
    const tag = { _embedded: { tags: [{ name: 'сайт-зеркала' }] } }
    // 2026-12-06 22:30 UTC = 2026-12-07 01:30 МСК
    const late = Date.parse('2026-12-06T22:30:00Z') / 1000
    const rows = channelRows([
      { ...base, ...tag, id: 1, status_id: 142, created_at: late },
      { ...base, ...tag, id: 2, status_id: 10, created_at: late },
      { ...base, id: 3, status_id: 143, created_at: late },
    ])
    expect(rows.find((r) => r.key === 'zerkala')).toEqual({ date: '2026-12-07', kind: 'channel', key: 'zerkala', metrics: { total: 2, paid: 0, open: 1, won: 1, lost: 0, paidMeasure: 0, paidDeal: 0, paidWon: 0, paidLost: 0 } })
    expect(rows.find((r) => r.key === 'other')?.metrics).toMatchObject({ total: 1, paid: 0, open: 0, won: 0, lost: 1 })
  })

  it('заявка с меткой рекламы считается отдельно', () => {
    const tag = { _embedded: { tags: [{ name: 'сайт-зеркала' }] } }
    const at = Date.parse('2026-12-09T09:00:00Z') / 1000
    const field = (field_name: string, value: string) => ({ field_name, values: [{ value }] })
    const rows = channelRows([
      { id: 1, name: 'x', pipeline_id: 1, status_id: 10, created_at: at, ...tag, custom_fields_values: [field('utm_source', 'yandex'), field('utm_medium', 'cpc')] },
      { id: 2, name: 'x', pipeline_id: 1, status_id: 10, created_at: at, ...tag, custom_fields_values: [field('yclid', '123456')] },
      { id: 3, name: 'x', pipeline_id: 1, status_id: 10, created_at: at, ...tag, custom_fields_values: [field('utm_source', 'google'), field('utm_medium', 'organic')] },
      { id: 4, name: 'x', pipeline_id: 1, status_id: 10, created_at: at, ...tag, custom_fields_values: null },
    ])
    expect(rows[0].metrics).toMatchObject({ total: 4, paid: 2 })
  })

  it('заявка с рекламы раскладывается по тому, докуда дошла: замер, оплата, успех, провал', () => {
    const tag = { _embedded: { tags: [{ name: 'сайт-зеркала' }] } }
    const at = Date.parse('2026-12-09T09:00:00Z') / 1000
    const ad = [{ field_name: 'yclid', values: [{ value: '1' }] }]
    const lead = (id: number, status_id: number, paid = true) => ({ id, name: 'x', pipeline_id: 1, status_id, created_at: at, ...tag, custom_fields_values: paid ? ad : null })
    // 10 — квалификация, 20 — «Замер назначен», 30 — «Заказ в работе», 99 — этап другой воронки
    const zones: Record<number, 1 | 2 | 3> = { 10: 1, 20: 2, 30: 3 }
    const rows = channelRows([lead(1, 10), lead(2, 20), lead(3, 30), lead(4, 142), lead(5, 143), lead(6, 99), lead(7, 30, false)], (id) => zones[id] ?? null)
    expect(rows[0].metrics).toMatchObject({ total: 7, paid: 6, paidMeasure: 3, paidDeal: 2, paidWon: 1, paidLost: 1 })
  })

  it('обращения ложатся в строку дня: всего и с рекламы; несобираемой цели нет ключа', () => {
    const site = siteRows('zerkala', [{ date: '2026-12-09', source: 'ad', engine: '', visits: 10, pageviews: 12 }])
    const rows = withGoals(site, 'zerkala', [
      { date: '2026-12-09', source: 'ad', goal: 'lead', reaches: 2 },
      { date: '2026-12-09', source: 'organic', goal: 'lead', reaches: 1 },
      { date: '2026-12-09', source: 'ad', goal: 'phone', reaches: 3 },
      { date: '2026-12-10', source: 'direct', goal: 'phone', reaches: 1 },
      { date: '2026-12-09', source: 'ad', goal: 'messenger', reaches: 5 },
    ], ['lead', 'phone'])
    const d9 = rows.find((r) => r.date === '2026-12-09')!.metrics
    expect(d9).toMatchObject({ visits: 10, lead: 3, lead_ad: 2, phone: 3, phone_ad: 3 })
    expect('messenger' in d9).toBe(false)
    expect(rows.find((r) => r.date === '2026-12-10')!.metrics).toMatchObject({ visits: 0, phone: 1, phone_ad: 0, lead: 0 })
  })

  it('расход по дням: ноль в днях без показов, копейки не теряются', () => {
    const site = siteRows('zerkala', [
      { date: '2026-12-08', source: 'direct', engine: '', visits: 3, pageviews: 3 },
      { date: '2026-12-09', source: 'ad', engine: '', visits: 4, pageviews: 4 },
    ])
    const rows = withSpend(site, 'zerkala', [{ date: '2026-12-09', spend: 1500.5 }])
    expect(rows.find((r) => r.date === '2026-12-08')!.metrics).toMatchObject({ spend: 0 })
    expect(rows.find((r) => r.date === '2026-12-09')!.metrics).toMatchObject({ spend: 1500.5 })
  })
})
