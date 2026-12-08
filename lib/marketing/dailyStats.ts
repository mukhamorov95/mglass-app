import { channelOf, type AmoLeadLite, type ChannelKey } from './channels'
import { moscowDate, sourceOf, SOURCES, type MetrikaRow, type SourceKey } from './traffic'

// Снимок дня для утреннего разбора: таблица marketing_daily_stats.
// Чистые функции — крон только ходит в Метрику и amo и кладёт результат.

export type StatRow = { date: string; kind: 'site' | 'page' | 'channel'; key: string; metrics: Record<string, number> }

const WON = 142
const LOST = 143

export function siteRows(slug: string, rows: MetrikaRow[]): StatRow[] {
  const byDate = new Map<string, Record<string, number>>()
  for (const r of rows) {
    let m = byDate.get(r.date)
    if (!m) {
      m = { visits: 0, pageviews: 0, ...Object.fromEntries(SOURCES.map((s) => [s.key, 0])) }
      byDate.set(r.date, m)
    }
    m.visits += r.visits
    m.pageviews += r.pageviews
    m[sourceOf(r) as SourceKey] += r.visits
  }
  return [...byDate].map(([date, metrics]) => ({ date, kind: 'site' as const, key: slug, metrics }))
}

export type PageRow = { date: string; path: string; visits: number }

// Входы с поиска на страницу. Ключ «slug|путь»; путь обрезаем, чтобы влез в ключ.
export function pageRows(slug: string, rows: PageRow[]): StatRow[] {
  return rows
    .filter((r) => r.visits > 0 && r.path)
    .map((r) => ({ date: r.date, kind: 'page' as const, key: `${slug}|${r.path.slice(0, 300)}`, metrics: { searchVisits: r.visits } }))
}

// Заявки по каналу в день создания; статус — на момент снимка, поэтому окно перезаписывается.
export function channelRows(leads: AmoLeadLite[]): StatRow[] {
  const map = new Map<string, StatRow>()
  for (const l of leads) {
    const date = moscowDate(l.created_at * 1000)
    const key: ChannelKey = channelOf(l)
    const id = `${date}|${key}`
    let row = map.get(id)
    if (!row) {
      row = { date, kind: 'channel', key, metrics: { total: 0, open: 0, won: 0, lost: 0 } }
      map.set(id, row)
    }
    row.metrics.total++
    if (l.status_id === WON) row.metrics.won++
    else if (l.status_id === LOST) row.metrics.lost++
    else row.metrics.open++
  }
  return [...map.values()]
}
