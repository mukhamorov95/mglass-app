// Рабочие часы обратного звонка с сайта: звоним сейчас или говорим, когда перезвоним.
// Время — московское (UTC+3, без перехода на летнее). Чистая функция под тестами.

export type CallbackHours = Record<string, [string, string] | null | undefined>

const MSK = 3 * 3600_000
const DAY = 86_400_000
const minutes = (hhmm: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm)
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN
}
const WEEKDAY = ['понедельник', 'вторник', 'среду', 'четверг', 'пятницу', 'субботу', 'воскресенье']

export type CallbackWindow = { open: true } | { open: false; opensAt: Date | null; label: string | null }

export function callbackWindow(now: Date, hours: CallbackHours): CallbackWindow {
  const local = new Date(now.getTime() + MSK)
  const isoDay = (d: Date) => ((d.getUTCDay() + 6) % 7) + 1
  const mins = local.getUTCHours() * 60 + local.getUTCMinutes()
  const today = hours[String(isoDay(local))]
  if (today) {
    const [s, e] = today.map(minutes)
    if (mins >= s && mins < e) return { open: true }
  }
  for (let add = 0; add <= 7; add++) {
    const d = new Date(local.getTime() + add * DAY)
    const h = hours[String(isoDay(d))]
    if (!h) continue
    const s = minutes(h[0])
    if (!Number.isFinite(s) || (add === 0 && mins >= s)) continue
    const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
    const opensAt = new Date(midnight + s * 60_000 - MSK)
    const when = add === 0 ? 'сегодня' : add === 1 ? 'завтра' : `в ${WEEKDAY[isoDay(d) - 1]}`
    return { open: false, opensAt, label: `${when} с ${h[0]}` }
  }
  return { open: false, opensAt: null, label: null }
}
