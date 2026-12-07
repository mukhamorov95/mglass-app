import { describe, expect, it } from 'vitest'
import { responseStats } from '@/lib/crm/responseStats'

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
