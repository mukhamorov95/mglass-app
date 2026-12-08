import { describe, expect, it } from 'vitest'
import { channelRows, pageRows, siteRows } from '@/lib/marketing/dailyStats'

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
    expect(rows.find((r) => r.key === 'zerkala')).toEqual({ date: '2026-12-07', kind: 'channel', key: 'zerkala', metrics: { total: 2, open: 1, won: 1, lost: 0 } })
    expect(rows.find((r) => r.key === 'other')?.metrics).toEqual({ total: 1, open: 0, won: 0, lost: 1 })
  })
})
