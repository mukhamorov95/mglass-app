// Периоды статистики сотрудников — общие для замерщиков и монтажных бригад.
// Всё по Москве, даты строками YYYY-MM-DD, границы включительно.

export type StatPeriod = '7d' | '30d' | 'month' | 'prev_month'
export const STAT_PERIODS: { key: StatPeriod; label: string }[] = [
  { key: '7d', label: '7 дней' },
  { key: '30d', label: '30 дней' },
  { key: 'month', label: 'Этот месяц' },
  { key: 'prev_month', label: 'Прошлый месяц' },
]

export type PeriodRange = { from: string; to: string; label: string }

const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь']

export function mskToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 3 * 3600_000).toISOString().slice(0, 10)
}

export function shiftDate(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function isStatPeriod(v: unknown): v is StatPeriod {
  return typeof v === 'string' && STAT_PERIODS.some(p => p.key === v)
}

export function periodRange(period: StatPeriod, today: string): PeriodRange {
  switch (period) {
    case '7d': return { from: shiftDate(today, -6), to: today, label: '7 дней' }
    case '30d': return { from: shiftDate(today, -29), to: today, label: '30 дней' }
    case 'month': return { from: `${today.slice(0, 7)}-01`, to: today, label: MONTHS[Number(today.slice(5, 7)) - 1] }
    case 'prev_month': {
      const first = `${today.slice(0, 7)}-01`
      const lastPrev = shiftDate(first, -1)
      return { from: `${lastPrev.slice(0, 7)}-01`, to: lastPrev, label: MONTHS[Number(lastPrev.slice(5, 7)) - 1] }
    }
  }
}

export const inRange = (date: string | null | undefined, r: { from: string; to: string }) =>
  !!date && date >= r.from && date <= r.to

// Семь дней начиная с today — для полоски «Моя неделя».
export function weekDays(today: string, n = 7): string[] {
  return Array.from({ length: n }, (_, i) => shiftDate(today, i))
}
