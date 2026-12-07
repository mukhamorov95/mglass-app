// Таймер первого ответа во «Входящих». Норматив 15 рабочих минут, подсвечиваем, не наказываем.
// Правило цвета (решение владельца 07.12.2026 по макету): красный — только там, где теряется
// клиент: новый клиент ждёт 15+ минут или пропущенный звонок. Повторному клиенту таймер не
// краснеет — максимум янтарный, иначе красным горит весь список и сигнал обесценивается.
// Считаются только рабочие минуты: ночное сообщение утром начинает отсчёт с открытия.
//
// Рабочее время менеджера — 9:00–18:00 по Москве, суббота и воскресенье не считаются (решения
// владельца 07.12). Поменять — здесь, в одном месте: экран и подпись под списком берут часы отсюда.

export const WORK_HOURS = { start: 9, end: 18 } as const
export const SOFT_LIMIT_MIN = 15
/** Новый клиент: с этой минуты таймер янтарный, с SOFT_LIMIT_MIN — красный. */
export const NEW_WARN_MIN = 8

const MSK_OFFSET_MS = 3 * 3600_000
const DAY_MS = 86_400_000

/** Рабочие минуты между двумя моментами (Москва, WORK_HOURS по будням). */
export function workMinutesBetween(from: Date, to: Date, hours: { start: number; end: number } = WORK_HOURS): number {
  const a = from.getTime() + MSK_OFFSET_MS
  const b = to.getTime() + MSK_OFFSET_MS
  if (!(b > a)) return 0
  let total = 0
  for (let day = Math.floor(a / DAY_MS) * DAY_MS; day < b; day += DAY_MS) {
    // day — полночь по Москве, сдвинутая в UTC, поэтому getUTCDay даёт московский день недели.
    const dow = new Date(day).getUTCDay()
    if (dow === 0 || dow === 6) continue
    const open = day + hours.start * 3600_000
    const close = day + hours.end * 3600_000
    const lo = Math.max(a, open)
    const hi = Math.min(b, close)
    if (hi > lo) total += hi - lo
  }
  return Math.floor(total / 60_000)
}

export type TimerLevel = 'ok' | 'warn' | 'late'
/** new — человек ни разу не отвечал клиенту; missed — ждёт только из-за пропущенного звонка. */
export type WaitKind = 'new' | 'repeat' | 'missed'

export function timerLevel(minutes: number, kind: WaitKind): TimerLevel {
  if (kind === 'missed') return 'late'
  if (kind === 'new') return minutes >= SOFT_LIMIT_MIN ? 'late' : minutes >= NEW_WARN_MIN ? 'warn' : 'ok'
  return minutes >= SOFT_LIMIT_MIN ? 'warn' : 'ok'
}

export function waitKind(r: { state: InboxState; last_reply_at: string | null }): WaitKind {
  if (r.state === 'missed') return 'missed'
  return r.last_reply_at ? 'repeat' : 'new'
}

/** «12 мин», «1 ч 05 мин», «3 дн» — сколько рабочего времени клиент ждёт. */
export function formatWait(minutes: number): string {
  if (minutes < 60) return `${minutes} мин`
  const workDay = (WORK_HOURS.end - WORK_HOURS.start) * 60
  if (minutes >= workDay) return `${Math.floor(minutes / workDay)} раб. дн`
  const h = Math.floor(minutes / 60)
  return `${h} ч ${String(minutes % 60).padStart(2, '0')} мин`
}

/** Пропущенный звонок без перезвона дольше этого срока уходит из «Входящих» (решение владельца 07.12). */
export const STALE_MISSED_DAYS = 15

export type InboxState = 'missed' | 'waiting' | 'stale' | 'none'

/**
 * Что показать по клиенту. Ждёт только из-за пропущенных звонков — «missed»: такие наверху
 * и в своей вкладке, чтобы перезвон не висел. Если последний пропущенный был больше
 * STALE_MISSED_DAYS назад, клиент из «Входящих» уходит («stale»). Отсчёт от последнего
 * звонка, а не от первого: кто продолжает звонить, тот не пропадает.
 */
export function inboxState(r: { waiting_since: string | null; missed_only: boolean | null; last_in_at: string | null }, now: Date): InboxState {
  if (!r.waiting_since) return 'none'
  if (!r.missed_only) return 'waiting'
  const last = Date.parse(r.last_in_at ?? r.waiting_since)
  return now.getTime() - last > STALE_MISSED_DAYS * DAY_MS ? 'stale' : 'missed'
}
