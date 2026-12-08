import { describe, expect, it } from 'vitest'
import { waitLabel } from '@/lib/crm/waitLabel'

describe('waitLabel', () => {
  const now = new Date('2026-12-08T00:30:00Z') // 03:30 МСК

  it('рабочие минуты есть — прежний таймер', () => {
    expect(waitLabel(12, '2026-12-07T14:00:00Z', now)).toBe('12 мин')
  })

  it('ночью ноль минут — время, когда клиент написал, тем же днём', () => {
    expect(waitLabel(0, '2026-12-07T23:14:00Z', now)).toBe('с 02:14')
  })

  it('написал вчера вечером — с датой', () => {
    expect(waitLabel(0, '2026-12-07T18:14:00Z', now)).toBe('с 07.12 21:14')
  })

  it('нет даты — прежний таймер', () => {
    expect(waitLabel(0, null, now)).toBe('0 мин')
  })
})
