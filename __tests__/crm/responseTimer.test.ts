import { describe, it, expect } from 'vitest'
import { workMinutesBetween, timerLevel, waitKind, formatWait, inboxState } from '@/lib/crm/responseTimer'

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
    expect(workMinutesBetween(msk('2026-12-03T17:50:00'), msk('2026-12-04T09:05:00'))).toBe(15)
  })

  it('после 18:00 таймер стоит до утра', () => {
    expect(workMinutesBetween(msk('2026-12-03T18:30:00'), msk('2026-12-03T22:00:00'))).toBe(0)
  })

  it('выходные не считаются: пятница 17:50 → понедельник 9:05 = 15 минут', () => {
    // 04.12.2026 — пятница, 07.12.2026 — понедельник
    expect(workMinutesBetween(msk('2026-12-04T17:50:00'), msk('2026-12-07T09:05:00'))).toBe(15)
    expect(workMinutesBetween(msk('2026-12-05T10:00:00'), msk('2026-12-06T17:00:00'))).toBe(0)
  })

  it('обратный порядок и ноль — ноль', () => {
    expect(workMinutesBetween(msk('2026-12-07T10:00:00'), msk('2026-12-07T09:00:00'))).toBe(0)
  })

  it('цвет: красный только у нового клиента с 15 мин и у пропущенного звонка', () => {
    expect(timerLevel(7, 'new')).toBe('ok')
    expect(timerLevel(8, 'new')).toBe('warn')
    expect(timerLevel(15, 'new')).toBe('late')
    expect(timerLevel(14, 'repeat')).toBe('ok')
    expect(timerLevel(15, 'repeat')).toBe('warn')
    expect(timerLevel(600, 'repeat')).toBe('warn')
    expect(timerLevel(0, 'missed')).toBe('late')
  })

  it('новый — кому человек ещё ни разу не ответил', () => {
    expect(waitKind({ state: 'waiting', last_reply_at: null })).toBe('new')
    expect(waitKind({ state: 'waiting', last_reply_at: '2026-12-01T10:00:00Z' })).toBe('repeat')
    expect(waitKind({ state: 'missed', last_reply_at: null })).toBe('missed')
  })

  it('подпись', () => {
    expect(formatWait(7)).toBe('7 мин')
    expect(formatWait(65)).toBe('1 ч 05 мин')
    expect(formatWait(9 * 60 * 3)).toBe('3 раб. дн')
  })

  it('пропущенные: свои наверху, старше 15 дней от последнего звонка — уходят', () => {
    const now = msk('2026-12-07T12:00:00')
    expect(inboxState({ waiting_since: null, missed_only: null, last_in_at: null }, now)).toBe('none')
    expect(inboxState({ waiting_since: '2026-12-01T10:00:00Z', missed_only: false, last_in_at: '2026-12-01T10:00:00Z' }, now)).toBe('waiting')
    expect(inboxState({ waiting_since: '2026-12-01T10:00:00Z', missed_only: true, last_in_at: '2026-12-01T10:00:00Z' }, now)).toBe('missed')
    expect(inboxState({ waiting_since: '2026-11-10T10:00:00Z', missed_only: true, last_in_at: '2026-11-15T10:00:00Z' }, now)).toBe('stale')
    // Первый звонок месяц назад, последний — неделю назад: человек всё ещё звонит, не прячем
    expect(inboxState({ waiting_since: '2026-11-08T10:00:00Z', missed_only: true, last_in_at: '2026-11-30T10:00:00Z' }, now)).toBe('missed')
    // Сообщения не прячем по давности: правило только про звонки
    expect(inboxState({ waiting_since: '2026-10-01T10:00:00Z', missed_only: false, last_in_at: '2026-10-01T10:00:00Z' }, now)).toBe('waiting')
  })
})
