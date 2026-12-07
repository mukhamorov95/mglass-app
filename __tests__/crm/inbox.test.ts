import { describe, it, expect } from 'vitest'
import { waitLevel, waitLabel, sortInbox } from '@/lib/crm/inbox'

const NOW = new Date('2026-12-07T12:00:00Z').getTime()
const ago = (min: number) => new Date(NOW - min * 60000).toISOString()

describe('waitLevel', () => {
  it('нет ожидания', () => expect(waitLevel(null, NOW)).toBe('none'))
  it('до 15 мин — ok', () => expect(waitLevel(ago(14), NOW)).toBe('ok'))
  it('15–30 — warn', () => expect(waitLevel(ago(15), NOW)).toBe('warn'))
  it('30+ — late', () => expect(waitLevel(ago(31), NOW)).toBe('late'))
})

describe('waitLabel', () => {
  it('минуты', () => expect(waitLabel(ago(7), NOW)).toBe('7 мин'))
  it('часы', () => expect(waitLabel(ago(125), NOW)).toBe('2 ч 5 мин'))
  it('дни', () => expect(waitLabel(ago(60 * 50), NOW)).toBe('2 дн'))
})

describe('sortInbox', () => {
  it('ждущие сверху, дольше ждёт — первым, остальные по свежести', () => {
    const rows = [
      { id: 1, waiting_since: null, last_at: ago(1) },
      { id: 2, waiting_since: ago(5), last_at: ago(5) },
      { id: 3, waiting_since: ago(40), last_at: ago(2) },
      { id: 4, waiting_since: null, last_at: ago(100) },
    ]
    expect(sortInbox(rows).map(r => r.id)).toEqual([3, 2, 1, 4])
  })
})
