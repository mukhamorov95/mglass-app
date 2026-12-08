import { channelOf, isPaidLead, type AmoLeadLite, type ChannelKey } from './channels'
import type { Zone } from '@/lib/salesZones'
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
// Заявки с рекламы (по меткам) дополнительно разложены по тому, докуда дошли: paidMeasure — сейчас на
// этапе зоны 2 «Продажа» или дальше (замер назначен и позже), paidDeal — зона 3 «Производство»
// (оплата получена) или «Успешно». Зона — по этапу воронки «Продажи» (zoneOf: id этапа → зона, lib/salesZones).
// Проваленная после замера заявка уже не видна как дошедшая: статус — на момент сбора.
export function channelRows(leads: AmoLeadLite[], zoneOf: (statusId: number) => Zone | null = () => null): StatRow[] {
  const map = new Map<string, StatRow>()
  for (const l of leads) {
    const date = moscowDate(l.created_at * 1000)
    const key: ChannelKey = channelOf(l)
    const id = `${date}|${key}`
    let row = map.get(id)
    if (!row) {
      row = { date, kind: 'channel', key, metrics: { total: 0, paid: 0, open: 0, won: 0, lost: 0, paidMeasure: 0, paidDeal: 0, paidWon: 0, paidLost: 0 } }
      map.set(id, row)
    }
    const paid = isPaidLead(l)
    row.metrics.total++
    if (paid) row.metrics.paid++
    if (l.status_id === WON) row.metrics.won++
    else if (l.status_id === LOST) row.metrics.lost++
    else row.metrics.open++
    if (!paid) continue
    const zone = l.status_id === WON ? 3 : l.status_id === LOST ? null : zoneOf(l.status_id)
    if (zone !== null && zone >= 2) row.metrics.paidMeasure++
    if (zone === 3) row.metrics.paidDeal++
    if (l.status_id === WON) row.metrics.paidWon++
    if (l.status_id === LOST) row.metrics.paidLost++
  }
  return [...map.values()]
}

export type GoalKey = 'lead' | 'phone' | 'messenger'
export const GOAL_KEYS: GoalKey[] = ['lead', 'phone', 'messenger']
export type GoalRow = { date: string; source: string; goal: GoalKey; reaches: number }

// Обращения на сайте ложатся в строку дня сайта: lead / phone / messenger и часть с рекламы (*_ad).
// Ключ пишется только у собираемых целей: «0» — обращений не было, нет ключа — цель не собирается.
export function withGoals(rows: StatRow[], slug: string, goals: GoalRow[], collected: GoalKey[]): StatRow[] {
  const byDate = new Map(rows.map((r) => [r.date, r]))
  const zero = () => Object.fromEntries(collected.flatMap((g) => [[g, 0], [`${g}_ad`, 0]]))
  for (const r of rows) Object.assign(r.metrics, zero())
  for (const g of goals) {
    if (!collected.includes(g.goal) || !g.reaches) continue
    let row = byDate.get(g.date)
    if (!row) {
      row = { date: g.date, kind: 'site', key: slug, metrics: { visits: 0, pageviews: 0, ...zero() } }
      byDate.set(g.date, row)
      rows.push(row)
    }
    row.metrics[g.goal] += g.reaches
    if (g.source === 'ad') row.metrics[`${g.goal}_ad`] += g.reaches
  }
  return rows
}

export type SpendRow = { date: string; spend: number }

// Расход рекламы по дням — в ту же строку сайта (spend).
export function withSpend(rows: StatRow[], slug: string, spend: SpendRow[]): StatRow[] {
  const byDate = new Map(rows.map((r) => [r.date, r]))
  for (const r of rows) r.metrics.spend = 0
  for (const s of spend) {
    let row = byDate.get(s.date)
    if (!row) {
      row = { date: s.date, kind: 'site', key: slug, metrics: { visits: 0, pageviews: 0, spend: 0 } }
      byDate.set(s.date, row)
      rows.push(row)
    }
    row.metrics.spend = Math.round((row.metrics.spend + s.spend) * 100) / 100
  }
  return rows
}
