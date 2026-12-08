// Перенос выездов из календаря офиса в installations. До 30.11 перенос был разовый:
// выгрузку календаря руками превращали в SQL (scripts/montage/gcal-import-sql.ts), и
// данные встали на 26.10, пока в календаре шли выезды каждый день. Здесь тот же разбор,
// но повторяемый: крон читает приватную ссылку iCal, строки обновляются по ключу события.
//
// Что календарь не трогает: статус, бригаду из справочника и отметку закрытия — их
// ставят в приложении. Из календаря приходят поля карточки; обновление только когда
// событие правили (LAST-MODIFIED изменился).

import { parseCalendarCard, type GcalEventLike, type CalendarCard } from './gcalCard'

export type SyncReport = {
  events: number
  cards: number
  notCards: string[]
  inserted: number
  updated: number
  unchanged: number
  canceled: number
  crewLinked: number
  crewUnknown: string[]
  lastSourceUpdate: string | null
  dry: boolean
}

type Res<T> = Promise<{ data: T | null; error: { message: string } | null }>
export type SyncDb = {
  from: (table: string) => {
    select: (cols: string) => {
      in: (col: string, vals: string[]) => Res<Record<string, unknown>[]>
      eq: (col: string, val: unknown) => Res<Record<string, unknown>[]>
    }
    insert: (rows: Record<string, unknown>[]) => { select: (cols: string) => Res<{ id: number }[]> }
    update: (row: Record<string, unknown>) => {
      eq: (col: string, val: unknown) => { select: (cols: string) => Res<{ id: number }[]> }
    }
  }
}

// Поля, которые принадлежат календарю: обновляются при правке события.
const SOURCE_FIELDS = [
  'order_no', 'order_nos', 'title', 'kind', 'client_name', 'phone', 'address', 'entry_note',
  'scheduled_date', 'time_from', 'time_to', 'contact_before', 'crew_members', 'amount',
  'amount_note', 'comment', 'source_updated_at',
] as const

// Причина из карточки пишется, только если в карточке она есть: причину, поставленную
// офисом в приложении, пустая карточка не стирает.
const sourceRow = (c: CalendarCard) => ({
  ...Object.fromEntries(SOURCE_FIELDS.map(k => [k, c[k as keyof CalendarCard] ?? null])),
  ...(c.fault_cause ? { fault_cause: c.fault_cause } : {}),
})

const chunks = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))
const norm = (s: string) => s.trim().toLowerCase()
const crewKey = (members: string[]) => members.map(norm).filter(Boolean).sort().join('|')

export async function syncInstallations(
  db: SyncDb,
  events: GcalEventLike[],
  opts: { today: string; dry?: boolean },
): Promise<SyncReport> {
  const dry = opts.dry === true
  const notCards: string[] = []
  const cards: CalendarCard[] = []
  // Отменённое событие картой не разбирается: если строка уже перенесена — закрываем её
  // как отменённую. Удалённое событие в ссылку iCal не попадает вовсе — такой выезд
  // остаётся назначенным, это потолок источника (MONTAGE_ROUTE.md).
  const canceledKeys: string[] = []
  for (const ev of events) {
    if (ev.status === 'cancelled') { canceledKeys.push(`gcal:${ev.id}`); continue }
    const c = parseCalendarCard(ev)
    if (c) cards.push(c)
    else notCards.push(`${(ev.start?.dateTime ?? ev.start?.date ?? '').slice(0, 10)} ${ev.summary ?? ''}`.trim())
  }

  const report: SyncReport = {
    events: events.length, cards: cards.length, notCards,
    inserted: 0, updated: 0, unchanged: 0, canceled: 0, crewLinked: 0, crewUnknown: [],
    lastSourceUpdate: cards.map(c => c.source_updated_at).filter(Boolean).sort().at(-1) ?? null,
    dry,
  }

  for (const part of chunks(canceledKeys, 200)) {
    const { data } = await db.from('installations').select('external_key, status').in('external_key', part)
    for (const r of data ?? []) {
      if (r.status === 'canceled') continue
      if (dry) { report.canceled += 1; continue }
      const { data: hit } = await db.from('installations')
        .update({ status: 'canceled' }).eq('external_key', String(r.external_key)).select('id')
      report.canceled += (hit ?? []).length
    }
  }

  if (!cards.length) return report

  // Что уже перенесено
  const known = new Map<string, string | null>()
  for (const part of chunks(cards.map(c => c.external_key), 200)) {
    const { data, error } = await db.from('installations').select('external_key, source_updated_at').in('external_key', part)
    if (error) throw new Error(`чтение installations: ${error.message}`)
    for (const r of data ?? []) known.set(String(r.external_key), (r.source_updated_at as string | null) ?? null)
  }

  const fresh = cards.filter(c => !known.has(c.external_key))
  const changed = cards.filter(c => {
    if (!known.has(c.external_key)) return false
    const was = known.get(c.external_key)
    const now = c.source_updated_at
    return (was ? Date.parse(was) : 0) !== (now ? Date.parse(now) : 0)
  })
  report.unchanged = cards.length - fresh.length - changed.length

  if (!dry) {
    for (const part of chunks(fresh, 100)) {
      const rows = part.map(c => ({
        ...sourceRow(c),
        external_key: c.external_key,
        source: 'gcal',
        // В календаре статусов нет: прошедший выезд приходит закрытым по дате.
        status: c.scheduled_date < opts.today ? 'done' : 'planned',
        created_by: 'Google Календарь',
      }))
      const { data, error } = await db.from('installations').insert(rows).select('id')
      if (error) throw new Error(`запись installations: ${error.message}`)
      report.inserted += (data ?? []).length
    }
    for (const c of changed) {
      const { data, error } = await db.from('installations').update(sourceRow(c)).eq('external_key', c.external_key).select('id')
      if (error) throw new Error(`правка installations: ${error.message}`)
      report.updated += (data ?? []).length
    }
  } else {
    report.inserted = fresh.length
    report.updated = changed.length
  }

  // Бригада из справочника — только при точном совпадении состава («Женя, Арген» = Арген + Женя).
  // Не совпало — состав остаётся текстом карточки, а имя попадает в отчёт: справочник неполон.
  const { data: crews } = await db.from('installation_crews').select('id, name').eq('active', true)
  const byKey = new Map<string, number>()
  for (const c of crews ?? []) byKey.set(crewKey(String(c.name ?? '').split(',')), Number(c.id))
  const unknown = new Set<string>()
  for (const c of cards) {
    if (!c.crew_members.length) continue
    const id = byKey.get(crewKey(c.crew_members))
    if (id === undefined) { unknown.add(c.crew_members.join(', ')); continue }
    // Только у новых строк: у перенесённой раньше бригаду мог поставить человек.
    if (dry || !fresh.includes(c)) continue
    const { data } = await db.from('installations').update({ crew_id: id }).eq('external_key', c.external_key).select('id')
    report.crewLinked += (data ?? []).length
  }
  report.crewUnknown = [...unknown].sort()
  return report
}

export function formatSyncReport(r: SyncReport): string {
  const lines = [
    `🔧 <b>Монтажи из календаря</b>${r.dry ? ' (проба)' : ''}`,
    `Событий: ${r.events}, карточек: ${r.cards}`,
    `Новых: ${r.inserted}, обновлено: ${r.updated}, без изменений: ${r.unchanged}`,
  ]
  if (r.canceled) lines.push(`Отменено в календаре: ${r.canceled}`)
  if (r.crewUnknown.length) lines.push(`Бригады не из справочника: ${r.crewUnknown.join(' · ')}`)
  if (r.notCards.length) lines.push(`Не карточки (личные события): ${r.notCards.length}`)
  return lines.join('\n')
}
