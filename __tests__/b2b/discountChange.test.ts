import { describe, it, expect } from 'vitest'
import {
  isDiscountChangeReason, discountReasonLabel, discountChanged, discountChangeBlocker,
  DISCOUNT_CHANGE_REASONS,
} from '@/lib/b2b/discountChange'

describe('смена скидки клиента (Д4)', () => {
  it('список причин закрытый, значения не повторяются', () => {
    const vals = DISCOUNT_CHANGE_REASONS.map(r => r.value)
    expect(new Set(vals).size).toBe(vals.length)
    expect(isDiscountChangeReason('volume')).toBe(true)
    expect(isDiscountChangeReason('договорились')).toBe(false)
    expect(discountReasonLabel('owner')).toBe('Решение владельца')
    expect(discountReasonLabel('xxx')).toBeNull()
  })

  it('пустое поле и ноль — одно и то же: скидки нет', () => {
    expect(discountChanged(null, 0)).toBe(false)
    expect(discountChanged('', 0)).toBe(false)
    expect(discountChanged(10, '10')).toBe(false)
    expect(discountChanged(10, 12)).toBe(true)
  })

  it('скидка не менялась — причина не нужна, и ничего не блокируется', () => {
    expect(discountChangeBlocker({ before: 10, after: 10, reason: null })).toBeNull()
  })

  it('скидка поменялась без причины — не сохраняем', () => {
    expect(discountChangeBlocker({ before: 10, after: 12, reason: null }))
      .toBe('Скидка клиента меняется с причиной — выберите её из списка.')
    expect(discountChangeBlocker({ before: 10, after: 12, reason: 'как договорились' }))
      .toBe('Скидка клиента меняется с причиной — выберите её из списка.')
  })

  it('причина из списка снимает блок', () => {
    expect(discountChangeBlocker({ before: 10, after: 12, reason: 'volume' })).toBeNull()
  })

  it('лимит проверяется только когда экран его знает', () => {
    // Неизвестный лимит не превращается в ноль: иначе запретили бы любую скидку,
    // а настоящую проверку делает триггер guard_b2b_client_money в базе.
    expect(discountChangeBlocker({ before: 0, after: 12, reason: 'volume' })).toBeNull()
    expect(discountChangeBlocker({ before: 0, after: 12, reason: 'volume', maxDiscount: 5 }))
      .toBe('Скидка 12 % выше вашего лимита 5 % — её ставит владелец.')
    expect(discountChangeBlocker({ before: 0, after: 12, reason: 'volume', maxDiscount: 5, isOwner: true }))
      .toBeNull()
  })

  it('диапазон 0–100 проверяется раньше причины', () => {
    expect(discountChangeBlocker({ before: 0, after: 120, reason: 'volume' })).toBe('Скидка клиента — от 0 до 100 %.')
    expect(discountChangeBlocker({ before: 0, after: -5, reason: 'volume' })).toBe('Скидка клиента — от 0 до 100 %.')
  })
})
