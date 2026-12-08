// Кабинет монтажника — чистая логика без базы (docs/installations/INSTALLER_CABINET.md).
// Выезд принадлежит человеку, если одно из его имён есть среди людей выезда (crew_members,
// из карточки календаря или формы) или в названии бригады справочника («Женя, Арген»).
// Здесь же неделя вперёд и статистика: одна формула для кабинета и для экрана руководства.

import type { FaultCause } from './faults'

export type TripStatus = 'planned' | 'done' | 'canceled' | 'unfinished'
export type TripKind = 'install' | 'claim' | 'rework' | 'stage'

export type Trip = {
  id: number
  order_no: string
  order_nos: string[] | null
  title: string | null
  client_name: string | null
  phone: string | null
  address: string | null
  entry_note: string | null
  scheduled_date: string | null
  time_from: string | null
  time_to: string | null
  contact_before: string | null
  comment: string | null
  status: TripStatus
  kind: TripKind
  crew_members: string[] | null
  crew_name: string | null      // название бригады справочника, если выезд привязан к ней
  result_note: string | null
  closed_by: string | null
  closed_at: string | null
  fault_cause?: FaultCause | null   // у доделки и рекламации: замер, производство, монтаж, другое
  fault_note?: string | null
}

export type InstallerLike = { id: number; name: string; aliases: string[] }

// «Лёха» и «Леха», «Женя » и «женя» — одно имя.
export const normName = (s: string) => s.trim().toLowerCase().replace(/ё/g, 'е')

// Название бригады справочника — люди через запятую, «и», «+» или «/».
export const splitCrewName = (s: string | null | undefined): string[] =>
  (s ?? '').split(/,|\+|\/|\s+и\s+/).map(x => x.trim()).filter(Boolean)

export function tripPeople(t: Pick<Trip, 'crew_members' | 'crew_name'>): string[] {
  const people = t.crew_members && t.crew_members.length ? t.crew_members : splitCrewName(t.crew_name)
  return people.map(normName).filter(Boolean)
}

export function belongsTo(t: Pick<Trip, 'crew_members' | 'crew_name'>, inst: Pick<InstallerLike, 'name' | 'aliases'>): boolean {
  const names = new Set([inst.name, ...inst.aliases].map(normName).filter(Boolean))
  return tripPeople(t).some(p => names.has(p))
}

// ─── Даты (Москва) ───────────────────────────────────────────────────────────

export const mskToday = (now = new Date()) =>
  new Date(now.getTime() + 3 * 3600_000).toISOString().slice(0, 10)

export const addDays = (d: string, n: number) =>
  new Date(Date.parse(d + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10)

// ─── Неделя вперёд ───────────────────────────────────────────────────────────

export type WeekDay = { date: string; trips: Trip[] }

const byTime = (a: Trip, b: Trip) =>
  (a.scheduled_date ?? '').localeCompare(b.scheduled_date ?? '') ||
  (a.time_from ?? '99').localeCompare(b.time_from ?? '99') || a.id - b.id

// Висит незаконченным: монтажник сам отметил «не закончено», или день прошёл, а выезд
// так и остался назначенным (никто не закрыл).
export const isHanging = (t: Trip, today: string) =>
  t.status === 'unfinished' || (t.status === 'planned' && !!t.scheduled_date && t.scheduled_date < today)

export function buildWeek(trips: Trip[], today: string, days = 7): { hanging: Trip[]; days: WeekDay[] } {
  const live = trips.filter(t => t.status !== 'canceled')
  const hanging = live.filter(t => isHanging(t, today)).sort(byTime)
  const out: WeekDay[] = []
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i)
    out.push({ date, trips: live.filter(t => t.scheduled_date === date && !isHanging(t, today)).sort(byTime) })
  }
  return { hanging, days: out }
}

// ─── Статистика ──────────────────────────────────────────────────────────────

export type InstallerStats = {
  trips: number        // выездов за период (без отменённых)
  done: number         // закрыто
  hanging: number      // висит незаконченным (на сегодня)
  upcoming: number     // ещё впереди в периоде
  installs: number     // из них монтажей
  reworks: number      // доделок
  claims: number       // рекламаций
  firstTime: number    // монтажей, после которых по заказу не было доделок и рекламаций
  firstTimePct: number | null
  claimPct: number | null
  selfClosed: number   // закрыто самим монтажником в кабинете
}

const orderKeys = (t: Trip) => {
  const all = [t.order_no, ...(t.order_nos ?? [])].map(s => (s ?? '').trim()).filter(Boolean)
  return new Set(all)
}

// `history` — все выезды человека (и раньше, и позже периода): чтобы понять, был ли
// после монтажа повторный выезд по тому же заказу.
export function installerStats(periodTrips: Trip[], today: string, history: Trip[] = periodTrips): InstallerStats {
  const live = periodTrips.filter(t => t.status !== 'canceled')
  const followUps = history.filter(t => t.status !== 'canceled' && (t.kind === 'claim' || t.kind === 'rework'))
  const installs = live.filter(t => t.kind === 'install' || t.kind === 'stage')
  const doneInstalls = installs.filter(t => t.status === 'done')
  const firstTime = doneInstalls.filter(t => {
    const keys = orderKeys(t)
    return !followUps.some(f => (f.scheduled_date ?? '') > (t.scheduled_date ?? '') && [...orderKeys(f)].some(k => keys.has(k)))
  }).length
  const claims = live.filter(t => t.kind === 'claim').length
  return {
    trips: live.length,
    done: live.filter(t => t.status === 'done').length,
    hanging: live.filter(t => isHanging(t, today)).length,
    upcoming: live.filter(t => t.status === 'planned' && !!t.scheduled_date && t.scheduled_date >= today).length,
    installs: live.filter(t => t.kind === 'install').length,
    reworks: live.filter(t => t.kind === 'rework').length,
    claims,
    firstTime,
    firstTimePct: doneInstalls.length ? Math.round(firstTime / doneInstalls.length * 100) : null,
    claimPct: live.length ? Math.round(claims / live.length * 100) : null,
    selfClosed: live.filter(t => t.status === 'done' && t.closed_by === 'installer').length,
  }
}

// Место в рейтинге: больше закрытых выездов → выше; при равенстве — меньше висящих,
// затем больше «с первого раза».
export function rankInstallers<T extends { stats: InstallerStats }>(rows: T[]): (T & { rank: number })[] {
  return [...rows]
    .sort((a, b) => b.stats.done - a.stats.done || a.stats.hanging - b.stats.hanging || (b.stats.firstTimePct ?? -1) - (a.stats.firstTimePct ?? -1))
    .map((r, i) => ({ ...r, rank: i + 1 }))
}

// Что монтажник может поменять сам: только свой выезд, не будущий, не отменённый.
export function installerCanSet(t: Pick<Trip, 'status' | 'scheduled_date'>, next: TripStatus, today: string): string | null {
  if (t.status === 'canceled') return 'Выезд отменён'
  if (next !== 'done' && next !== 'unfinished' && next !== 'planned') return 'Такой статус ставит офис'
  if (t.scheduled_date && t.scheduled_date > today) return 'Отметить можно в день выезда'
  return null
}

// «0829-2+0823-2, #0869-2» → ['0829-2', '0823-2', '0869-2']: один выезд закрывает несколько заказов.
export const splitOrderNos = (s: string): string[] =>
  [...new Set(s.split(/[+,;\s]+/).map(x => x.trim().replace(/^#/, '')).filter(Boolean))]

// Сколько выездов уже стоит у каждого из людей в этот день (кроме редактируемого) —
// подсказка в форме, чтобы не поставить человека в два конца города сразу.
export function busyThatDay(trips: Pick<Trip, 'id' | 'scheduled_date' | 'status' | 'crew_members' | 'crew_name'>[], date: string, people: string[], exceptId?: number | null): Record<string, number> {
  const out: Record<string, number> = {}
  for (const p of people) {
    out[p] = trips.filter(t => t.id !== exceptId && t.scheduled_date === date && t.status !== 'canceled' && tripPeople(t).includes(normName(p))).length
  }
  return out
}

// ─── Рейтинг для руководства (К3) ────────────────────────────────────────────

export type KindFilter = 'all' | TripKind
export type BoardRow = { key: string; name: string; subtitle: string | null; photo_url: string | null; stats: InstallerStats; rank: number }

type BoardInstaller = InstallerLike & { photo_url?: string | null; crew_id?: number | null; active?: boolean }
type BoardTrip = Trip & { crew_id?: number | null }

const inPeriod = (t: Trip, from: string, to: string) => !!t.scheduled_date && t.scheduled_date >= from && t.scheduled_date <= to

// Бригада = её люди из справочника: выезд бригады — выезд любого её человека или выезд,
// привязанный к бригаде напрямую. Один выезд считается один раз, даже если ехали оба.
export function crewTrips(trips: BoardTrip[], crewId: number, members: InstallerLike[]): BoardTrip[] {
  return trips.filter(t => t.crew_id === crewId || members.some(m => belongsTo(t, m)))
}

export function buildBoard(
  installers: BoardInstaller[],
  crews: { id: number; name: string }[],
  trips: BoardTrip[],
  opts: { from: string; to: string; today: string; kind: KindFilter },
): { people: BoardRow[]; crews: BoardRow[] } {
  const byKind = (t: Trip) => opts.kind === 'all' || t.kind === opts.kind
  const active = installers.filter(i => i.active !== false)
  const row = (key: string, name: string, subtitle: string | null, photo: string | null, mine: Trip[]) => ({
    key, name, subtitle, photo_url: photo,
    // Повторный выезд считается против монтажа, кто бы ни ездил доделывать (тот же расчёт,
    // что в отчёте «Где теряем», lib/installations/faults.ts).
    stats: installerStats(mine.filter(t => inPeriod(t, opts.from, opts.to) && byKind(t)), opts.today, trips),
  })
  const people = rankInstallers(active.map(i => {
    const crew = crews.find(c => c.id === i.crew_id)
    return row(`p${i.id}`, i.name, crew ? `бригада «${crew.name}»` : null, i.photo_url ?? null, trips.filter(t => belongsTo(t, i)))
  }).filter(r => r.stats.trips > 0))
  const crewRows = rankInstallers(crews.map(c => {
    const members = active.filter(i => i.crew_id === c.id)
    if (!members.length) return null
    return row(`c${c.id}`, members.map(m => m.name).join(' + '), `бригада «${c.name}»`, null, crewTrips(trips, c.id, members))
  }).filter((r): r is NonNullable<typeof r> => r !== null && r.stats.trips > 0))
  return { people, crews: crewRows }
}
