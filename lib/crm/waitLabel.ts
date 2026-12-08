import { formatWait } from './responseTimer'

const MSK = 'Europe/Moscow'
const day = (d: Date) => d.toLocaleDateString('ru-RU', { timeZone: MSK, day: '2-digit', month: '2-digit' })
const time = (d: Date) => d.toLocaleTimeString('ru-RU', { timeZone: MSK, hour: '2-digit', minute: '2-digit' })

// Пока рабочие минуты не пошли (ночь, выходные), «0 мин» читается как «ответили сразу».
// Тогда показываем, с какого момента клиент ждёт: «с 02:14» или «с 06.12 21:14».
export function waitLabel(minutes: number, since: string | Date | null | undefined, now: Date): string {
  if (minutes > 0 || !since) return formatWait(minutes)
  const s = new Date(since)
  if (Number.isNaN(s.getTime())) return formatWait(minutes)
  return day(s) === day(now) ? `с ${time(s)}` : `с ${day(s)} ${time(s)}`
}
