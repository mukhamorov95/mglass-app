import { describe, it, expect } from 'vitest'
import { eventsFromIcs } from '@/lib/installations/ics'
import { syncInstallations, type SyncDb } from '@/lib/installations/gcalSync'
import type { GcalEventLike } from '@/lib/installations/gcalCard'

// Формат ссылки iCal — как его отдаёт Google Календарь (перенос строк по 75 знаков,
// экранирование запятых, UID с хвостом @google.com). Люди, телефоны и адреса выдуманы.
const ics = (events: string) => `BEGIN:VCALENDAR
PRODID:-//Google Inc//Google Calendar 70.9054//EN
VERSION:2.0
CALSCALE:GREGORIAN
METHOD:PUBLISH
X-WR-CALNAME:office@example.com
${events}END:VCALENDAR
`

const CARD_HTML = '<table dir="ltr"><tbody><tr><td><b>Время</b></td><td>10:00</td></tr>'
  + '<tr><td><b>Номер заказа</b></td><td>#0955-3</td></tr>'
  + '<tr><td><b>Бригада</b></td><td>Арген,Женя</td></tr>'
  + '<tr><td><b>Изделие</b></td><td>Лофт</td></tr>'
  + '<tr><td><b>ФИО</b></td><td>Нина</td></tr>'
  + '<tr><td><b>Адрес</b></td><td><b>Москва, ул. Пример, д.15к3</b></td></tr>'
  + '<tr><td><b>телефон </b></td><td>89990000002</td></tr>'
  + '<tr><td><b>сумма монтажа</b></td><td><b>40.000</b></td></tr></tbody></table>'

// Перенос по-гугловски: продолжение строки начинается с пробела
const fold = (line: string) => {
  const out = [line.slice(0, 73)]
  for (let i = 73; i < line.length; i += 72) out.push(' ' + line.slice(i, i + 72))
  return out.join('\n')
}

const VEVENT = `BEGIN:VEVENT
DTSTART;TZID=Europe/Moscow:20261120T100000
DTEND;TZID=Europe/Moscow:20261120T110000
DTSTAMP:20261130T100000Z
UID:15nghof18irsjt7dj265nivn45@google.com
CREATED:20261119T092652Z
${fold('DESCRIPTION:' + CARD_HTML.replace(/,/g, '\\,'))}
LAST-MODIFIED:20261119T130330Z
SEQUENCE:0
STATUS:CONFIRMED
SUMMARY:#0955-3 Лофт
END:VEVENT
`

describe('ссылка iCal календаря офиса', () => {
  it('событие в ссылке = событие Calendar API: id без @google.com, карточка целиком', () => {
    const events = eventsFromIcs(ics(VEVENT))
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      id: '15nghof18irsjt7dj265nivn45',
      summary: '#0955-3 Лофт',
      start: { dateTime: '2026-11-20T10:00:00' },
      updated: '2026-11-19T13:03:30.000Z',
      status: 'confirmed',
    })
    // перенос строк склеен, экранированные запятые вернулись
    expect(events[0].description).toBe(CARD_HTML)
  })

  it('день без времени и отменённое событие читаются', () => {
    const events = eventsFromIcs(ics(
      `BEGIN:VEVENT\nDTSTART;VALUE=DATE:20261121\nUID:d1@google.com\nSTATUS:CANCELLED\nSUMMARY:x\nEND:VEVENT\n`,
    ))
    expect(events[0]).toMatchObject({ id: 'd1', start: { date: '2026-11-21' }, status: 'cancelled' })
  })

  it('HTML-вид карточки берётся из X-ALT-DESC, когда DESCRIPTION — текст', () => {
    const events = eventsFromIcs(ics(
      `BEGIN:VEVENT\nDTSTART;TZID=Europe/Moscow:20261120T100000\nUID:h1@google.com\n`
      + `DESCRIPTION:Время 10:00\\nНомер заказа #0955-3\n`
      + `${fold('X-ALT-DESC;FMTTYPE=text/html:' + CARD_HTML.replace(/,/g, '\\,'))}\nSUMMARY:y\nEND:VEVENT\n`,
    ))
    expect(events[0].description).toBe(CARD_HTML)
  })

  it('мусор вместо ссылки — ноль событий, а не ноль карточек', () => {
    expect(eventsFromIcs('<html>Sign in</html>')).toEqual([])
  })
})

// ——— запись в installations ———

type Row = Record<string, unknown>
function fakeDb(existing: Row[], crews: Row[]) {
  const log = { inserted: [] as Row[], updated: [] as { row: Row; key: unknown }[] }
  const db: SyncDb = {
    from: (table: string) => ({
      select: () => ({
        in: async (_c: string, vals: string[]) => ({
          data: existing.filter(r => vals.includes(String(r.external_key))), error: null,
        }),
        eq: async () => ({ data: table === 'installation_crews' ? crews : existing, error: null }),
      }),
      insert: (rows: Row[]) => ({
        select: async () => { log.inserted.push(...rows); return { data: rows.map((_, i) => ({ id: i + 1 })), error: null } },
      }),
      update: (row: Row) => ({
        eq: (_c: string, val: unknown) => ({
          select: async () => { log.updated.push({ row, key: val }); return { data: [{ id: 1 }], error: null } },
        }),
      }),
    }),
  }
  return { db, log }
}

const ev = (id: string, date: string, crew: string, updated: string): GcalEventLike => ({
  id,
  summary: '#0955-3 Лофт',
  description: CARD_HTML.replace('Арген,Женя', crew),
  start: { dateTime: `${date}T10:00:00+03:00` },
  updated,
  status: 'confirmed',
})

const CREWS = [{ id: 1, name: 'Женя, Арген' }]

describe('перенос выездов календаря', () => {
  it('новый выезд пишется, бригада из справочника ставится по составу', async () => {
    const { db, log } = fakeDb([], CREWS)
    const r = await syncInstallations(db, [ev('a1', '2026-11-20', 'Арген,Женя', '2026-11-19T13:03:30Z')], { today: '2026-11-30' })
    expect(r).toMatchObject({ events: 1, cards: 1, inserted: 1, updated: 0, unchanged: 0, crewLinked: 1, crewUnknown: [] })
    // прошедший выезд приходит закрытым: в календаре статусов нет
    expect(log.inserted[0]).toMatchObject({ external_key: 'gcal:a1', source: 'gcal', status: 'done', amount: 40000 })
    expect(log.updated[0]).toMatchObject({ row: { crew_id: 1 }, key: 'gcal:a1' })
  })

  it('будущий выезд — назначен', async () => {
    const { db, log } = fakeDb([], CREWS)
    await syncInstallations(db, [ev('a2', '2026-12-05', 'Арген,Женя', '2026-11-19T13:03:30Z')], { today: '2026-11-30' })
    expect(log.inserted[0]).toMatchObject({ external_key: 'gcal:a2', status: 'planned', scheduled_date: '2026-12-05' })
  })

  it('событие не правили — строку не трогаем', async () => {
    const existing = [{ external_key: 'gcal:a1', source_updated_at: '2026-11-19T13:03:30+00:00' }]
    const { db, log } = fakeDb(existing, CREWS)
    const r = await syncInstallations(db, [ev('a1', '2026-11-20', 'Арген,Женя', '2026-11-19T13:03:30Z')], { today: '2026-11-30' })
    expect(r).toMatchObject({ inserted: 0, updated: 0, unchanged: 1, crewLinked: 0 })
    expect(log.inserted).toHaveLength(0)
    expect(log.updated).toHaveLength(0)
  })

  it('событие правили — обновляются только поля календаря, статус и бригада остаются', async () => {
    const existing = [{ external_key: 'gcal:a1', source_updated_at: '2026-11-19T13:03:30+00:00' }]
    const { db, log } = fakeDb(existing, CREWS)
    const r = await syncInstallations(db, [ev('a1', '2026-11-21', 'Арген,Женя', '2026-11-25T09:00:00Z')], { today: '2026-11-30' })
    expect(r).toMatchObject({ inserted: 0, updated: 1, unchanged: 0, crewLinked: 0 })
    const keys = Object.keys(log.updated[0].row)
    expect(keys).toContain('scheduled_date')
    expect(keys).not.toContain('status')
    expect(keys).not.toContain('crew_id')
    expect(keys).not.toContain('closed_at')
  })

  it('бригады нет в справочнике — состав остаётся текстом, имя в отчёте', async () => {
    const { db, log } = fakeDb([], CREWS)
    const r = await syncInstallations(db, [ev('a3', '2026-11-20', 'Виталий', '2026-11-19T13:03:30Z')], { today: '2026-11-30' })
    expect(r.crewUnknown).toEqual(['Виталий'])
    expect(r.crewLinked).toBe(0)
    expect(log.inserted[0]).toMatchObject({ crew_members: ['Виталий'] })
  })

  it('проба ничего не пишет', async () => {
    const { db, log } = fakeDb([], CREWS)
    const r = await syncInstallations(db, [ev('a4', '2026-11-20', 'Арген,Женя', '2026-11-19T13:03:30Z')], { today: '2026-11-30', dry: true })
    expect(r).toMatchObject({ dry: true, inserted: 1 })
    expect(log.inserted).toHaveLength(0)
    expect(log.updated).toHaveLength(0)
  })

  it('выезд отменили в календаре — перенесённая строка закрывается как отменённая', async () => {
    const existing = [{ external_key: 'gcal:a5', status: 'planned', source_updated_at: '2026-11-19T13:03:30+00:00' }]
    const { db, log } = fakeDb(existing, CREWS)
    const r = await syncInstallations(db, [{ ...ev('a5', '2026-12-05', 'Арген,Женя', '2026-11-25T09:00:00Z'), status: 'cancelled' }], { today: '2026-11-30' })
    expect(r).toMatchObject({ cards: 0, canceled: 1, inserted: 0 })
    expect(log.updated[0]).toMatchObject({ row: { status: 'canceled' }, key: 'gcal:a5' })
    expect(log.inserted).toHaveLength(0)
  })

  it('отменили событие, которого в приложении нет — ничего не пишем', async () => {
    const { db, log } = fakeDb([], CREWS)
    const r = await syncInstallations(db, [{ ...ev('a6', '2026-12-05', 'Арген,Женя', '2026-11-25T09:00:00Z'), status: 'cancelled' }], { today: '2026-11-30' })
    expect(r.canceled).toBe(0)
    expect(log.updated).toHaveLength(0)
  })

  it('личное событие в том же календаре карточкой не считается', async () => {
    const { db } = fakeDb([], CREWS)
    const r = await syncInstallations(db, [
      { id: 'p1', summary: 'Набрать Сергею', description: 'перезвонить', start: { dateTime: '2026-11-20T10:00:00+03:00' }, updated: '2026-11-19T13:03:30Z', status: 'confirmed' },
    ], { today: '2026-11-30' })
    expect(r).toMatchObject({ events: 1, cards: 0, inserted: 0 })
    expect(r.notCards).toEqual(['2026-11-20 Набрать Сергею'])
  })
})
