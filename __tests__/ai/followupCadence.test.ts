import { describe, it, expect } from 'vitest'
import { businessDaysBetween, dueFollowup, FOLLOWUP_TEXTS, FOLLOWUP_BUSINESS_DAYS } from '@/lib/avito/followupCadence'

const msk = (s: string) => Date.parse(`${s}T12:00:00+03:00`)

describe('followupCadence', () => {
  it('считает только будни', () => {
    // пт 4 дек → пн 7 дек: один рабочий день
    expect(businessDaysBetween(msk('2026-12-04'), msk('2026-12-07'))).toBe(1)
    expect(businessDaysBetween(msk('2026-12-07'), msk('2026-12-14'))).toBe(5)
    expect(businessDaysBetween(msk('2026-12-07'), msk('2026-12-07'))).toBe(0)
  })

  it('напоминания на 2, 5, 8 и 14 рабочий день', () => {
    expect(FOLLOWUP_BUSINESS_DAYS).toEqual([2, 5, 8, 14])
    expect(FOLLOWUP_TEXTS).toHaveLength(4)
    const from = msk('2026-12-07') // понедельник
    expect(dueFollowup(0, from, msk('2026-12-08'))).toBeNull()
    expect(dueFollowup(0, from, msk('2026-12-09'))).toBe(0)
    expect(dueFollowup(1, from, msk('2026-12-11'))).toBeNull()
    expect(dueFollowup(1, from, msk('2026-12-14'))).toBe(1)
    expect(dueFollowup(2, from, msk('2026-12-17'))).toBe(2)
    expect(dueFollowup(3, from, msk('2026-12-24'))).toBeNull()
    expect(dueFollowup(3, from, msk('2026-12-25'))).toBe(3)
    expect(dueFollowup(4, from, msk('2027-01-30'))).toBeNull()
  })
})
