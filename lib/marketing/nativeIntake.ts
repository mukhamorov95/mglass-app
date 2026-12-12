import { addDays } from './traffic'

// Только однозначные коды из наших форм/виджета. Общие site, envybox и configurator-3d
// не привязываем к домену по догадке; source формы не доказывает рекламный канал.
const NATIVE_ROUTES: Readonly<Record<string, readonly { code: string; label: string }[]>> = {
  pro: [{ code: 'site-pro', label: 'Формы и квиз' }, { code: 'widget-pro', label: 'Обратный звонок' }],
  zerkala: [{ code: 'site-zerkala', label: 'Форма сайта' }, { code: 'widget-zerkala', label: 'Обратный звонок' }],
  peregorodki: [{ code: 'widget-peregorodki', label: 'Обратный звонок' }],
}

export const MAX_NATIVE_INTAKE_ROWS = 500
export const nativeIntakeRoutes = (slug: string) => Object.hasOwn(NATIVE_ROUTES, slug) ? NATIVE_ROUTES[slug] : []

export function nativeIntakeBounds(from: string, to: string) {
  return { start: `${from}T00:00:00+03:00`, end: `${addDays(to, 1)}T00:00:00+03:00` }
}

export type NativeIntakeRow = {
  source: string
  deal_id: number | string | null
  deal: { system_of_record: string | null } | null
}

type Counts = { requests: number; nativeDeals: number; unlinked: number; otherLinks: number }
export type NativeIntakeCounts = {
  total: Counts
  routes: (Counts & { code: string; label: string })[]
}
export type NativeIntakeResult =
  | { kind: 'ready'; counts: NativeIntakeCounts }
  | { kind: 'limit' | 'unavailable' | 'not-mapped' }

function bucket() {
  return { requests: 0, unlinked: 0, otherLinks: 0, ids: new Set<string>() }
}

function add(b: ReturnType<typeof bucket>, r: NativeIntakeRow) {
  b.requests++
  if (r.deal_id == null) b.unlinked++
  else if (r.deal?.system_of_record === 'app') b.ids.add(String(r.deal_id))
  else b.otherLinks++
}

function counts({ requests, unlinked, otherLinks, ids }: ReturnType<typeof bucket>): Counts {
  return { requests, unlinked, otherLinks, nativeDeals: ids.size }
}

export function summarizeNativeIntake(slug: string, rows: NativeIntakeRow[]): NativeIntakeResult {
  const routes = nativeIntakeRoutes(slug)
  if (!routes.length) return { kind: 'not-mapped' }
  if (rows.length > MAX_NATIVE_INTAKE_ROWS) return { kind: 'limit' }

  const total = bucket()
  const bySource = new Map(routes.map(r => [r.code, bucket()]))
  for (const row of rows) {
    const source = bySource.get(row.source)
    if (!source) continue
    add(source, row)
    add(total, row)
  }
  return {
    kind: 'ready',
    counts: { total: counts(total), routes: routes.map(r => ({ ...r, ...counts(bySource.get(r.code)!) })) },
  }
}
