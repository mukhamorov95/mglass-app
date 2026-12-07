import { describe, expect, it } from 'vitest'
import { silentChannels } from '@/lib/crm/channelHealth'

const msk = (s: string) => new Date(`${s}+03:00`)

describe('сторож каналов', () => {
  const now = msk('2026-12-07T13:00:00') // понедельник

  it('Авито: ~10 в день и тишина с 18.11 — тревога', () => {
    const out = silentChannels([{ channel: 'avito', last_in_at: '2026-11-18T16:34:01Z', in_30d: 174, in_prev_30d: 461 }], now)
    expect(out).toHaveLength(1)
    expect(out[0].channel).toBe('avito')
    expect(out[0].silentWorkDays).toBeGreaterThan(10)
  })

  it('живой канал с сообщением час назад — тихо', () => {
    expect(silentChannels([{ channel: 'telegram', last_in_at: '2026-12-07T09:00:00Z', in_30d: 1490, in_prev_30d: 1240 }], now)).toEqual([])
  })

  it('выходные не считаются: последнее в пятницу вечером, в понедельник днём — ещё не тревога', () => {
    expect(silentChannels([{ channel: 'phone', last_in_at: '2026-12-04T14:00:00Z', in_30d: 181, in_prev_30d: 176 }], now)).toEqual([])
  })

  it('редкий канал (сайт) не тревожит, даже если молчит месяц', () => {
    expect(silentChannels([{ channel: 'site', last_in_at: '2026-10-02T08:00:00Z', in_30d: 0, in_prev_30d: 1 }], now)).toEqual([])
  })
})
