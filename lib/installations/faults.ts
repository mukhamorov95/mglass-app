// Где теряем: причина каждой доделки и рекламации (замер, производство, монтаж, другое)
// и доля монтажей, закрытых с первого раза, по бригадам. Чистая логика без базы.
//
// Причину ставит офис: в форме выезда она обязательна для доделки и рекламации, у выездов
// из календаря — строкой «Причина: …» в карточке или вручную в «Монтажах». Пока причины нет,
// выезд виден в отчёте как «без причины» — его надо разобрать, иначе цифры врут.

import { belongsTo, type InstallerLike, type Trip } from './installers'

export type FaultCause = 'measure' | 'production' | 'install' | 'other'

export const FAULT_CAUSES: { key: FaultCause; label: string; hint: string }[] = [
  { key: 'measure',    label: 'Замер',        hint: 'Неверный размер, не учли нишу, розетку, уклон' },
  { key: 'production', label: 'Производство', hint: 'Брак стекла, кромки, фурнитуры; не тот размер в цехе' },
  { key: 'install',    label: 'Монтаж',       hint: 'Недокрутили, не выставили, повредили, забыли деталь' },
  { key: 'other',      label: 'Другое',       hint: 'Клиент передумал, поставщик, стройка у клиента — напишите словами' },
]

export const causeLabel = (c: string | null | undefined) =>
  FAULT_CAUSES.find(x => x.key === c)?.label ?? 'Без причины'

export const isFaultCause = (c: unknown): c is FaultCause =>
  typeof c === 'string' && FAULT_CAUSES.some(x => x.key === c)

export const isFollowUp = (t: Pick<Trip, 'kind'>) => t.kind === 'rework' || t.kind === 'claim'

// Что не так с причиной выезда; null — можно сохранять.
export function faultProblem(kind: string, cause: unknown, note: string | null | undefined): string | null {
  if (kind !== 'rework' && kind !== 'claim') return null
  if (!isFaultCause(cause)) return kind === 'claim' ? 'Укажите причину рекламации' : 'Укажите причину доделки'
  if (cause === 'other' && !(note ?? '').trim()) return 'Причина «другое» — напишите словами, что случилось'
  return null
}

// Слово из карточки календаря «Причина: монтаж» → код. Не узнали — null, не угадываем.
export function faultCauseOf(text: string | null | undefined): FaultCause | null {
  const t = (text ?? '').toLowerCase().replace(/ё/g, 'е')
  if (!t.trim()) return null
  if (/замер/.test(t)) return 'measure'
  if (/производ|цех|брак|завод/.test(t)) return 'production'
  if (/монтаж|установ|бригад/.test(t)) return 'install'
  if (/друг|проч|клиент/.test(t)) return 'other'
  return null
}

// ─── Отчёт ───────────────────────────────────────────────────────────────────

export type CauseKey = FaultCause | 'unknown'
export type CauseCounts = Record<CauseKey, number>
const zero = (): CauseCounts => ({ measure: 0, production: 0, install: 0, other: 0, unknown: 0 })
const keyOf = (t: Trip): CauseKey => (isFaultCause(t.fault_cause) ? t.fault_cause : 'unknown')

export type LossCrewRow = {
  key: string
  name: string
  installs: number          // закрытых монтажей и этапов в периоде
  firstTime: number         // из них без доделок и рекламаций после
  firstTimePct: number | null
  followUps: number         // доделок и рекламаций по этим заказам (после монтажа, кто бы ни ездил)
  reworks: number
  claims: number
  byCause: CauseCounts
}

export type LossReport = {
  from: string
  to: string
  total: { followUps: number; reworks: number; claims: number; byCause: CauseCounts; byKind: { rework: CauseCounts; claim: CauseCounts } }
  crews: LossCrewRow[]
  people: LossCrewRow[]
  unclassified: Trip[]      // выезды периода без причины — разобрать
}

const orderKeys = (t: Trip) =>
  new Set([t.order_no, ...(t.order_nos ?? [])].map(s => (s ?? '').trim()).filter(Boolean))

const inPeriod = (t: Trip, from: string, to: string) => !!t.scheduled_date && t.scheduled_date >= from && t.scheduled_date <= to

// Доделки и рекламации, которые пришли после монтажа по тому же заказу.
export function followUpsAfter(install: Trip, followUps: Trip[]): Trip[] {
  const keys = orderKeys(install)
  return followUps.filter(f =>
    (f.scheduled_date ?? '') > (install.scheduled_date ?? '') && [...orderKeys(f)].some(k => keys.has(k)))
}

function lossRow(key: string, name: string, mine: Trip[], followUps: Trip[], from: string, to: string): LossCrewRow {
  const installs = mine.filter(t => (t.kind === 'install' || t.kind === 'stage') && t.status === 'done' && inPeriod(t, from, to))
  const linked = new Map<number, Trip>()
  let firstTime = 0
  for (const i of installs) {
    const after = followUpsAfter(i, followUps)
    if (!after.length) firstTime += 1
    for (const f of after) linked.set(f.id, f)
  }
  const byCause = zero()
  for (const f of linked.values()) byCause[keyOf(f)] += 1
  const list = [...linked.values()]
  return {
    key, name,
    installs: installs.length,
    firstTime,
    firstTimePct: installs.length ? Math.round(firstTime / installs.length * 100) : null,
    followUps: list.length,
    reworks: list.filter(t => t.kind === 'rework').length,
    claims: list.filter(t => t.kind === 'claim').length,
    byCause,
  }
}

type LossTrip = Trip & { crew_id?: number | null }
type LossInstaller = InstallerLike & { crew_id?: number | null; active?: boolean }

// `trips` — все выезды с запасом после периода: доделка через месяц после монтажа тоже
// считается против монтажа. Повторный выезд считается против бригады, которая монтировала,
// даже если доделывать ездили другие люди.
export function lossReport(
  trips: LossTrip[],
  installers: LossInstaller[],
  crews: { id: number; name: string }[],
  opts: { from: string; to: string },
): LossReport {
  const { from, to } = opts
  const live = trips.filter(t => t.status !== 'canceled')
  const followUps = live.filter(isFollowUp)
  const periodFollowUps = followUps.filter(t => inPeriod(t, from, to))

  const total = {
    followUps: periodFollowUps.length,
    reworks: periodFollowUps.filter(t => t.kind === 'rework').length,
    claims: periodFollowUps.filter(t => t.kind === 'claim').length,
    byCause: zero(),
    byKind: { rework: zero(), claim: zero() },
  }
  for (const t of periodFollowUps) {
    total.byCause[keyOf(t)] += 1
    total.byKind[t.kind as 'rework' | 'claim'][keyOf(t)] += 1
  }

  const active = installers.filter(i => i.active !== false)
  const crewRows = crews.map(c => {
    const members = active.filter(i => i.crew_id === c.id)
    if (!members.length) return null
    const mine = live.filter(t => t.crew_id === c.id || members.some(m => belongsTo(t, m)))
    return lossRow(`c${c.id}`, members.map(m => m.name).join(' + '), mine, followUps, from, to)
  }).filter((r): r is LossCrewRow => r !== null && r.installs > 0)

  const people = active
    .map(i => lossRow(`p${i.id}`, i.name, live.filter(t => belongsTo(t, i)), followUps, from, to))
    .filter(r => r.installs > 0)

  const byPct = (a: LossCrewRow, b: LossCrewRow) => (a.firstTimePct ?? 101) - (b.firstTimePct ?? 101) || b.followUps - a.followUps
  return {
    from, to, total,
    crews: crewRows.sort(byPct),
    people: people.sort(byPct),
    unclassified: periodFollowUps.filter(t => keyOf(t) === 'unknown')
      .sort((a, b) => (b.scheduled_date ?? '').localeCompare(a.scheduled_date ?? '') || b.id - a.id),
  }
}
