import { describe, expect, it } from 'vitest'
import { feedCounts, mergeFeed, type FeedActivity } from '@/lib/crm/dealFeed'

const act = (id: number, at: string, over: Partial<FeedActivity> = {}): FeedActivity => ({
  id, kind: 'message', channel: 'whatsapp', direction: 'in', author_kind: 'client', author_name: null,
  text: 't', attachments: null, meta: null, occurred_at: at, ...over,
})

describe('mergeFeed', () => {
  it('сводит переписку и этапы по времени, новые снизу', () => {
    const feed = mergeFeed(
      [act(2, '2026-12-07T10:00:00Z'), act(1, '2026-12-07T08:00:00Z')],
      [{ id: 5, from_stage: 'A', to_stage: 'B', by_name: 'В', at: '2026-12-07T09:00:00+00:00' }],
    )
    expect(feed.map(e => e.key)).toEqual(['a1', 's5', 'a2'])
  })
  it('сравнивает время как время, а не как строку (Z против +03:00)', () => {
    const feed = mergeFeed([act(1, '2026-12-07T08:30:00Z')], [{ id: 1, from_stage: null, to_stage: 'X', by_name: null, at: '2026-12-07T11:00:00+03:00' }])
    expect(feed.map(e => e.key)).toEqual(['s1', 'a1'])
  })
})

describe('feedCounts', () => {
  it('пропущенный — входящий звонок без разговора', () => {
    const c = feedCounts([
      act(1, '2026-12-07T08:00:00Z', { kind: 'call', direction: 'in', meta: { talk_sec: 0 } }),
      act(2, '2026-12-07T08:00:00Z', { kind: 'call', direction: 'in', meta: { talk_sec: 40 } }),
      act(3, '2026-12-07T08:00:00Z', { kind: 'call', direction: 'out', meta: { talk_sec: 0 } }),
      act(4, '2026-12-07T08:00:00Z'),
      act(5, '2026-12-07T08:00:00Z', { kind: 'system' }),
    ])
    expect(c).toEqual({ calls: 3, missed: 1, messages: 1 })
  })
})
