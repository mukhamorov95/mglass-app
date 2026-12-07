import { describe, expect, it } from 'vitest'
import { LOSS_REASONS, parseLossReason } from '@/lib/crm/lossReasons'

describe('parseLossReason', () => {
  it('принимает причину из списка, с пробелами по краям', () => {
    expect(parseLossReason(`  ${LOSS_REASONS[0]} `)).toBe(LOSS_REASONS[0])
  })
  it('свободный текст, пусто и не строка — отказ', () => {
    expect(parseLossReason('просто не купил')).toBeNull()
    expect(parseLossReason('')).toBeNull()
    expect(parseLossReason(5)).toBeNull()
  })
})
