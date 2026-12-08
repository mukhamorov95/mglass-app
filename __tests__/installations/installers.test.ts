import { describe, it, expect } from 'vitest'
import { belongsTo, buildWeek, installerStats, rankInstallers, installerCanSet, splitCrewName, mskToday, type Trip } from '@/lib/installations/installers'

let seq = 0
const trip = (p: Partial<Trip>): Trip => ({
  id: ++seq, order_no: '0001-1', order_nos: null, title: null, client_name: null, phone: null, address: null,
  entry_note: null, scheduled_date: '2026-12-08', time_from: null, time_to: null, contact_before: null, comment: null,
  status: 'planned', kind: 'install', crew_members: null, crew_name: null, result_note: null, closed_by: null, closed_at: null,
  ...p,
})

describe('belongsTo', () => {
  const vova = { name: 'Вова', aliases: ['Вова', 'Владимир'] }
  const lyoha = { name: 'Лёха', aliases: ['Леха'] }
  it('по людям выезда, без регистра и ё', () => {
    expect(belongsTo(trip({ crew_members: ['владимир '] }), vova)).toBe(true)
    expect(belongsTo(trip({ crew_members: ['Лёха'] }), lyoha)).toBe(true)
    expect(belongsTo(trip({ crew_members: ['Арген'] }), vova)).toBe(false)
  })
  it('по названию бригады, если людей нет', () => {
    expect(belongsTo(trip({ crew_name: 'Женя, Арген' }), { name: 'Арген', aliases: [] })).toBe(true)
    expect(splitCrewName('Женя и Арген + Вова')).toEqual(['Женя', 'Арген', 'Вова'])
  })
  it('люди выезда важнее бригады справочника', () => {
    expect(belongsTo(trip({ crew_members: ['Вова'], crew_name: 'Женя, Арген' }), { name: 'Арген', aliases: [] })).toBe(false)
  })
})

describe('buildWeek', () => {
  const today = '2026-12-08'
  it('7 дней, по времени; висящие отдельно; отменённые не видны', () => {
    const w = buildWeek([
      trip({ scheduled_date: '2026-12-08', time_from: '14:00' }),
      trip({ scheduled_date: '2026-12-08', time_from: '09:00' }),
      trip({ scheduled_date: '2026-12-10', status: 'canceled' }),
      trip({ scheduled_date: '2026-12-05' }),                        // день прошёл, не закрыт
      trip({ scheduled_date: '2026-12-08', status: 'unfinished' }),  // сам отметил
      trip({ scheduled_date: '2026-12-20' }),                        // за горизонтом
    ], today)
    expect(w.days).toHaveLength(7)
    expect(w.days[0].trips.map(t => t.time_from)).toEqual(['09:00', '14:00'])
    expect(w.days[2].trips).toHaveLength(0)
    expect(w.hanging).toHaveLength(2)
    expect(w.days.flatMap(d => d.trips)).toHaveLength(2)
  })
})

describe('installerStats', () => {
  const today = '2026-12-08'
  it('считает закрытые, висящие, рекламации и «с первого раза»', () => {
    const rows = [
      trip({ order_no: 'A', scheduled_date: '2026-12-01', status: 'done', closed_by: 'installer' }),
      trip({ order_no: 'B', scheduled_date: '2026-12-02', status: 'done' }),
      trip({ order_no: 'B', scheduled_date: '2026-12-04', status: 'done', kind: 'rework' }),
      trip({ order_no: 'C', scheduled_date: '2026-12-03', status: 'done', kind: 'claim' }),
      trip({ order_no: 'D', scheduled_date: '2026-12-05' }),
      trip({ order_no: 'E', scheduled_date: '2026-12-09' }),
      trip({ order_no: 'F', scheduled_date: '2026-12-06', status: 'canceled' }),
    ]
    const s = installerStats(rows, today)
    expect(s).toMatchObject({ trips: 6, done: 4, hanging: 1, upcoming: 1, installs: 4, reworks: 1, claims: 1, firstTime: 1, selfClosed: 1 })
    expect(s.firstTimePct).toBe(50)
    expect(s.claimPct).toBe(17)
  })
  it('повторный выезд по одному из нескольких номеров заказа тоже считается', () => {
    const rows = [
      trip({ order_no: 'A+B', order_nos: ['A', 'B'], scheduled_date: '2026-12-01', status: 'done' }),
      trip({ order_no: 'B', scheduled_date: '2026-12-03', status: 'done', kind: 'claim' }),
    ]
    expect(installerStats(rows, today).firstTime).toBe(0)
  })
  it('пусто — без процентов', () => {
    expect(installerStats([], today)).toMatchObject({ trips: 0, firstTimePct: null, claimPct: null })
  })
})

describe('rankInstallers', () => {
  it('по закрытым, затем меньше висящих', () => {
    const base = installerStats([], '2026-12-08')
    const r = rankInstallers([
      { n: 'a', stats: { ...base, done: 3, hanging: 2 } },
      { n: 'b', stats: { ...base, done: 5 } },
      { n: 'c', stats: { ...base, done: 3, hanging: 0 } },
    ])
    expect(r.map(x => `${x.rank}${x.n}`)).toEqual(['1b', '2c', '3a'])
  })
})

describe('installerCanSet', () => {
  it('будущий и отменённый нельзя; статусы офиса нельзя', () => {
    expect(installerCanSet({ status: 'planned', scheduled_date: '2026-12-09' }, 'done', '2026-12-08')).toMatch(/в день/)
    expect(installerCanSet({ status: 'canceled', scheduled_date: '2026-12-08' }, 'done', '2026-12-08')).toMatch(/отменён/)
    expect(installerCanSet({ status: 'planned', scheduled_date: '2026-12-08' }, 'canceled', '2026-12-08')).toMatch(/офис/)
    expect(installerCanSet({ status: 'planned', scheduled_date: '2026-12-07' }, 'unfinished', '2026-12-08')).toBeNull()
  })
})

describe('mskToday', () => {
  it('после 21:00 UTC — уже завтра по Москве', () => {
    expect(mskToday(new Date('2026-12-07T21:30:00Z'))).toBe('2026-12-08')
  })
})

import { splitOrderNos, busyThatDay } from '@/lib/installations/installers'

describe('splitOrderNos', () => {
  it('плюс, запятая, пробел, решётка; без повторов', () => {
    expect(splitOrderNos('0829-2+0823-2, #0869-2 0829-2')).toEqual(['0829-2', '0823-2', '0869-2'])
    expect(splitOrderNos('  ')).toEqual([])
  })
})

describe('busyThatDay', () => {
  it('считает выезды человека в день, кроме редактируемого и отменённых', () => {
    const rows = [
      trip({ id: 901, scheduled_date: '2026-12-10', crew_members: ['Арген', 'Женя'] }),
      trip({ id: 902, scheduled_date: '2026-12-10', crew_name: 'Женя, Арген' }),
      trip({ id: 903, scheduled_date: '2026-12-10', crew_members: ['Арген'], status: 'canceled' }),
      trip({ id: 904, scheduled_date: '2026-12-11', crew_members: ['Арген'] }),
    ]
    expect(busyThatDay(rows, '2026-12-10', ['Арген', 'Вова'], 902)).toEqual({ 'Арген': 1, 'Вова': 0 })
  })
})

import { buildBoard } from '@/lib/installations/installers'

describe('buildBoard', () => {
  const installers = [
    { id: 1, name: 'Арген', aliases: [], crew_id: 1 },
    { id: 2, name: 'Женя', aliases: [], crew_id: 1 },
    { id: 3, name: 'Вова', aliases: ['Владимир'], crew_id: 2 },
    { id: 4, name: 'Виталий', aliases: [], crew_id: null },
  ]
  const crews = [{ id: 1, name: 'Женя, Арген' }, { id: 2, name: 'Владимир' }]
  const trips = [
    trip({ id: 1, order_no: 'X1', scheduled_date: '2026-12-01', status: 'done', crew_members: ['Арген', 'Женя'] }),
    trip({ id: 2, order_no: 'X2', scheduled_date: '2026-12-02', status: 'done', crew_members: ['Женя', 'Фаррух'] }),
    trip({ id: 3, scheduled_date: '2026-12-03', status: 'done', crew_members: ['Вова'] }),
    trip({ id: 4, scheduled_date: '2026-12-03', status: 'done', crew_members: ['Вова'], kind: 'claim' }),
    trip({ id: 5, scheduled_date: '2026-11-03', status: 'done', crew_members: ['Виталий'] }),
  ]
  it('бригада считает выезд один раз; люди — каждый свои; вне периода не входит', () => {
    const b = buildBoard(installers, crews, trips, { from: '2026-12-01', to: '2026-12-31', today: '2026-12-08', kind: 'all' })
    expect(b.crews.map(c => [c.name, c.stats.trips, c.rank])).toEqual([['Арген + Женя', 2, 1], ['Вова', 2, 2]])
    expect(b.people.map(p => [p.name, p.stats.trips])).toEqual([['Женя', 2], ['Вова', 2], ['Арген', 1]])
    expect(b.people.find(p => p.name === 'Виталий')).toBeUndefined()
  })
  it('вкладка по виду выезда', () => {
    const b = buildBoard(installers, crews, trips, { from: '2026-12-01', to: '2026-12-31', today: '2026-12-08', kind: 'claim' })
    expect(b.crews.map(c => c.name)).toEqual(['Вова'])
  })
})
