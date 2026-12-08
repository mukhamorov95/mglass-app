import { describe, it, expect } from 'vitest'
import { parseBudgetRub, dealAmount, isBigDeal, BIG_DEAL_RUB } from '@/lib/avito/bigDeal'

describe('крупная сделка (от 100 000 ₽)', () => {
  it('порог владельца', () => expect(BIG_DEAL_RUB).toBe(100_000))

  it('читает бюджет клиента', () => {
    expect(parseBudgetRub('150 000 ₽')).toBe(150_000)
    expect(parseBudgetRub('около 150к')).toBe(150_000)
    expect(parseBudgetRub('до 200 тыс')).toBe(200_000)
    expect(parseBudgetRub('1,2 млн')).toBe(1_200_000)
    expect(parseBudgetRub('80000')).toBe(80_000)
  })

  it('размеры и штуки за бюджет не принимает', () => {
    expect(parseBudgetRub('3 штуки')).toBeNull()
    expect(parseBudgetRub(null)).toBeNull()
  })

  it('берёт большую из предварительной цены и бюджета', () => {
    expect(dealAmount(90_000, '120 тыс')).toBe(120_000)
    expect(dealAmount('130000', null)).toBe(130_000)
    expect(dealAmount(null, null)).toBeNull()
  })

  it('от 100 000 ₽ включительно', () => {
    expect(isBigDeal(100_000)).toBe(true)
    expect(isBigDeal(99_999)).toBe(false)
    expect(isBigDeal(null)).toBe(false)
  })
})
