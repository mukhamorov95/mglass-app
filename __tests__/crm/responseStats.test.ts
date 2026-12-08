import { describe, expect, it } from 'vitest'
import { responseStats, statsByManager, NO_OWNER, type OwnedEpisode } from '@/lib/crm/responseStats'

const at = (s: string) => `${s}+03:00`

describe('скорость первого ответа', () => {
  it('медиана в рабочих минутах, доля в 15 минут, разбивка по менеджерам', () => {
    const s = responseStats([
      { started_at: at('2026-12-07T10:00:00'), start_kind: 'message', replied_at: at('2026-12-07T10:05:00'), replied_by: 'Яна' },
      { started_at: at('2026-12-07T11:00:00'), start_kind: 'message', replied_at: at('2026-12-07T11:40:00'), replied_by: 'Яна' },
      { started_at: at('2026-12-07T12:00:00'), start_kind: 'message', replied_at: at('2026-12-07T12:10:00'), replied_by: 'Алина' },
      // ночью написал, утром в 9:20 ответили — 20 рабочих минут, а не 10 часов
      { started_at: at('2026-12-06T23:00:00'), start_kind: 'message', replied_at: at('2026-12-07T09:20:00'), replied_by: 'Алина' },
      { started_at: at('2026-12-07T13:00:00'), start_kind: 'message', replied_at: null, replied_by: null },
    ])
    expect(s).toMatchObject({ episodes: 5, replied: 4, within: 2, medianMin: 15 })
    expect(s.byManager).toEqual([
      { name: 'Яна', replied: 2, within: 1, medianMin: 23 },
      { name: 'Алина', replied: 2, within: 1, medianMin: 15 },
    ])
  })

  it('пропущенные звонки и без перезвона', () => {
    const s = responseStats([
      { started_at: at('2026-12-07T10:00:00'), start_kind: 'call', replied_at: at('2026-12-07T10:30:00'), replied_by: 'звонок' },
      { started_at: at('2026-12-07T11:00:00'), start_kind: 'call', replied_at: null, replied_by: null },
    ])
    expect(s).toMatchObject({ missedCalls: 2, missedNoCallback: 1 })
  })

  it('пусто — без медианы', () => {
    expect(responseStats([]).medianMin).toBeNull()
  })
})

describe('statsByManager', () => {
  // Вторник 08.12.2026, рабочее время: 10:00 МСК = 07:00Z.
  const at = (min: number) => new Date(Date.parse('2026-12-08T07:00:00Z') + min * 60_000).toISOString()
  const ep = (owner: string | null, replied_by: string | null, replyMin: number | null, kind = 'message'): OwnedEpisode =>
    ({ owner, replied_by, start_kind: kind, started_at: at(0), replied_at: replyMin == null ? null : at(replyMin) })
  it('по ответственному; без него — по ответившему; иначе — «без ответственного»', () => {
    const rows = statsByManager([
      ep('Яна', 'Александра', 5), ep('Яна', null, null, 'call'), ep(null, 'Алина', 40), ep(null, null, null), ep(null, 'звонок', 3),
    ])
    const yana = rows.find(r => r.name === 'Яна')!
    expect(yana).toMatchObject({ episodes: 2, replied: 1, within: 1, noReply: 1, missedCalls: 1, missedNoCallback: 1, byReplier: 0 })
    expect(rows.find(r => r.name === 'Алина')).toMatchObject({ episodes: 1, within: 0, byReplier: 1 })
    expect(rows.at(-1)).toMatchObject({ name: NO_OWNER, episodes: 2, noReply: 1 })
  })
})
