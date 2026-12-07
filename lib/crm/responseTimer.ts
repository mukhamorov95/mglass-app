// Таймер первого ответа во «Входящих» (решение владельца 07.12.2026): норматив 15 минут,
// мягкий — подсвечиваем, не наказываем. До 15 минут серый, до 30 янтарный, дальше красный.
// Считаются только рабочие минуты: ночное сообщение утром начинает отсчёт с открытия.
//
// Рабочее время владелец ещё не назвал (вопрос в концепции, раздел «Что нужно от владельца
// для Э1»). Пока 9:00–21:00 по Москве каждый день; поменять — здесь, в одном месте.

export const WORK_HOURS = { start: 9, end: 21 } as const
export const SOFT_LIMIT_MIN = 15
export const HARD_LIMIT_MIN = 30

const MSK_OFFSET_MS = 3 * 3600_000
const DAY_MS = 86_400_000

/** Рабочие минуты между двумя моментами (Москва, WORK_HOURS каждый день). */
export function workMinutesBetween(from: Date, to: Date, hours: { start: number; end: number } = WORK_HOURS): number {
  const a = from.getTime() + MSK_OFFSET_MS
  const b = to.getTime() + MSK_OFFSET_MS
  if (!(b > a)) return 0
  let total = 0
  for (let day = Math.floor(a / DAY_MS) * DAY_MS; day < b; day += DAY_MS) {
    const open = day + hours.start * 3600_000
    const close = day + hours.end * 3600_000
    const lo = Math.max(a, open)
    const hi = Math.min(b, close)
    if (hi > lo) total += hi - lo
  }
  return Math.floor(total / 60_000)
}

export type TimerLevel = 'ok' | 'warn' | 'late'

export function timerLevel(minutes: number): TimerLevel {
  if (minutes >= HARD_LIMIT_MIN) return 'late'
  if (minutes >= SOFT_LIMIT_MIN) return 'warn'
  return 'ok'
}

/** «12 мин», «1 ч 05 мин», «3 дн» — сколько рабочего времени клиент ждёт. */
export function formatWait(minutes: number): string {
  if (minutes < 60) return `${minutes} мин`
  const workDay = (WORK_HOURS.end - WORK_HOURS.start) * 60
  if (minutes >= workDay) return `${Math.floor(minutes / workDay)} раб. дн`
  const h = Math.floor(minutes / 60)
  return `${h} ч ${String(minutes % 60).padStart(2, '0')} мин`
}
