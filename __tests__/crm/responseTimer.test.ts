import { describe, it, expect } from 'vitest'
import { workMinutesBetween, timerLevel, formatWait } from '@/lib/crm/responseTimer'

// Время в тестах — московское, записанное через смещение +03:00.
const msk = (s: string) => new Date(`${s}+03:00`)

describe('таймер первого ответа', () => {
  it('днём считает минуты как есть', () => {
    expect(workMinutesBetween(msk('2026-12-07T10:00:00'), msk('2026-12-07T10:17:00'))).toBe(17)
  })

  it('ночь не считается: сообщение в 23:00 утром в 9:10 ждёт 10 минут', () => {
    expect(workMinutesBetween(msk('2026-12-06T23:00:00'), msk('2026-12-07T09:10:00'))).toBe(10)
  })

  it('вечер до закрытия в 18:00 плюс утро после открытия', () => {
    expect(workMinutesBetween(msk('2026-12-06T17:50:00'), msk('2026-12-07T09:05:00'))).toBe(15)
  })

  it('после 18:00 таймер стоит до утра', () => {
    expect(workMinutesBetween(msk('2026-12-06T18:30:00'), msk('2026-12-06T22:00:00'))).toBe(0)
  })

  it('обратный порядок и ноль — ноль', () => {
    expect(workMinutesBetween(msk('2026-12-07T10:00:00'), msk('2026-12-07T09:00:00'))).toBe(0)
  })

  it('цвет: до 15 серый, 15–29 янтарный, от 30 красный', () => {
    expect(timerLevel(14)).toBe('ok')
    expect(timerLevel(15)).toBe('warn')
    expect(timerLevel(29)).toBe('warn')
    expect(timerLevel(30)).toBe('late')
  })

  it('подпись', () => {
    expect(formatWait(7)).toBe('7 мин')
    expect(formatWait(65)).toBe('1 ч 05 мин')
    expect(formatWait(9 * 60 * 3)).toBe('3 раб. дн')
  })
})
