// Статистика замерщиков за период (кабинет замерщика и рейтинг для руководства).
// Чистая функция над строками measure_requests — без базы, проверяется тестами.
//
// Правила счёта:
//  · проведено — status=done, дата замера (по Москве) в периоде;
//  · отменено — cancelled_at в периоде, у заявки был замерщик;
//  · висит — сейчас, без периода: время прошло, а замер не отмечен, плюс сложности;
//  · впереди — назначенные на ближайшие 7 дней начиная с сегодня;
//  · выезды ₽ — итоговая цена выезда по проведённым (finalPrice).
// Место — по проведённым, при равенстве выше тот, у кого меньше висит.

import { finalPrice, type VisitPayment } from '@/lib/measure/money'
import { mskDate } from '@/lib/measure/slots'
import { inRange, shiftDate, type PeriodRange } from '@/lib/team-stats/period'

export type StatRow = {
  id: number
  status: string
  is_repeat: boolean
  measurer_id: string | null
  measurer_name: string | null
  scheduled_at: string | null
  cancelled_at: string | null
  visit_price: number | string | null
  actual_price: number | string | null
  visit_payment: VisitPayment | null
  result_note: string | null
  photos: string[] | null
}

export type MeasurerStat = {
  id: string
  name: string
  rank: number
  done: number
  doneNew: number
  doneRepeat: number
  cancelled: number
  overdue: number
  issues: number
  ahead: number
  revenue: number
  paidOnsite: number
  paymentMarked: number
  withResult: number      // проведённые, где есть файлы или записан итог
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null)

export function measurerStats(
  rows: StatRow[],
  measurers: { id: string; name: string }[],
  range: Pick<PeriodRange, 'from' | 'to'>,
  today: string,
): MeasurerStat[] {
  const by = new Map<string, MeasurerStat>()
  const get = (id: string, name: string | null) => {
    let s = by.get(id)
    if (!s) {
      s = { id, name: name || 'замерщик', rank: 0, done: 0, doneNew: 0, doneRepeat: 0, cancelled: 0, overdue: 0, issues: 0, ahead: 0, revenue: 0, paidOnsite: 0, paymentMarked: 0, withResult: 0 }
      by.set(id, s)
    }
    return s
  }
  for (const m of measurers) get(m.id, m.name)

  const weekEnd = shiftDate(today, 6)
  const seen = new Set<number>()
  for (const r of rows) {
    if (!r.measurer_id || seen.has(r.id)) continue
    seen.add(r.id)
    const s = get(r.measurer_id, r.measurer_name)
    const day = r.scheduled_at ? mskDate(r.scheduled_at) : null
    if (r.status === 'done' && inRange(day, range)) {
      s.done++
      if (r.is_repeat) s.doneRepeat++; else s.doneNew++
      s.revenue += finalPrice(r)
      if (r.visit_payment) { s.paymentMarked++; if (r.visit_payment === 'onsite') s.paidOnsite++ }
      if ((Array.isArray(r.photos) && r.photos.length > 0) || (r.result_note ?? '').trim()) s.withResult++
    }
    if (r.status === 'cancelled' && r.cancelled_at && inRange(mskDate(r.cancelled_at), range)) s.cancelled++
    if (r.status === 'issue') s.issues++
    if (r.status === 'scheduled' && day) {
      if (day < today) s.overdue++
      else if (day <= weekEnd) s.ahead++
    }
  }

  const list = [...by.values()].sort((a, b) =>
    b.done - a.done || (a.overdue + a.issues) - (b.overdue + b.issues) || a.name.localeCompare(b.name, 'ru'))
  list.forEach((s, i) => { s.rank = i + 1 })
  return list
}

export const statShares = (s: MeasurerStat) => ({
  cancelRate: pct(s.cancelled, s.done + s.cancelled),
  onsiteRate: pct(s.paidOnsite, s.paymentMarked),
  resultRate: pct(s.withResult, s.done),
  avgCheck: s.done ? Math.round(s.revenue / s.done) : null,
})
