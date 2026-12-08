import { describe, it, expect } from 'vitest'
import { unverifiedInAnswer, numberWarning } from '@/lib/agents/numberCheck'

const src = 'Оплачено: 1 250 000 ₽, цель 500 000 ₽ (250%). В цехе 12 заказов.'

describe('сверка цифр ответа', () => {
  it('цифры из данных проходят', () => {
    expect(unverifiedInAnswer('Оплачено 1 250 000 ₽ — 250% цели, в цехе 12', src)).toEqual([])
  })
  it('выдуманная цифра ловится', () => {
    expect(unverifiedInAnswer('В цехе 17 заказов', src)).toEqual(['17'])
    expect(numberWarning('Оплачено 2 000 000 ₽', src)).toContain('2 000 000')
  })
  it('сроки и годы не считаются данными', () => {
    expect(unverifiedInAnswer('Цикл 2-7 дней, к 2027 году', src)).toEqual([])
  })
})
