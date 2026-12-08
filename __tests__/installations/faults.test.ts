import { describe, it, expect } from 'vitest'
import { faultCauseOf, faultProblem, followUpsAfter, lossReport } from '@/lib/installations/faults'
import { parseCalendarCard } from '@/lib/installations/gcalCard'
import type { Trip } from '@/lib/installations/installers'

let seq = 0
const trip = (p: Partial<Trip> & { crew_id?: number | null }): Trip & { crew_id?: number | null } => ({
  id: ++seq, order_no: '0001-1', order_nos: null, title: null, client_name: null, phone: null, address: null,
  entry_note: null, scheduled_date: '2026-11-10', time_from: null, time_to: null, contact_before: null, comment: null,
  status: 'done', kind: 'install', crew_members: null, crew_name: null, result_note: null, closed_by: null, closed_at: null,
  fault_cause: null, fault_note: null,
  ...p,
})

describe('faultProblem', () => {
  it('у монтажа причина не нужна', () => expect(faultProblem('install', null, null)).toBeNull())
  it('у доделки и рекламации обязательна', () => {
    expect(faultProblem('rework', null, null)).toMatch(/доделки/)
    expect(faultProblem('claim', 'bad', null)).toMatch(/рекламации/)
    expect(faultProblem('claim', 'install', null)).toBeNull()
  })
  it('«другое» — только со словами', () => {
    expect(faultProblem('rework', 'other', ' ')).toMatch(/словами/)
    expect(faultProblem('rework', 'other', 'клиент передумал')).toBeNull()
  })
})

describe('faultCauseOf', () => {
  it('слово из карточки → код', () => {
    expect(faultCauseOf('замер')).toBe('measure')
    expect(faultCauseOf('Брак стекла')).toBe('production')
    expect(faultCauseOf('монтаж')).toBe('install')
    expect(faultCauseOf('другое')).toBe('other')
    expect(faultCauseOf('непонятно')).toBeNull()
    expect(faultCauseOf('')).toBeNull()
  })
})

describe('карточка календаря с причиной', () => {
  const ev = (summary: string, extra: string) => ({
    id: 'x', summary, start: { date: '2026-12-01' },
    description: `Номер заказа\n0900-1\nБригада\nЖеня, Арген\n${extra}`,
  })
  it('у доделки причина разбирается', () => {
    expect(parseCalendarCard(ev('Доделка', 'Причина\nмонтаж'))?.fault_cause).toBe('install')
  })
  it('не узнали — слово уходит в комментарий', () => {
    const c = parseCalendarCard(ev('Доделка', 'Причина\nхз'))!
    expect(c.fault_cause).toBeNull()
    expect(c.comment).toContain('Причина: хз')
  })
  it('у монтажа причины нет', () => {
    expect(parseCalendarCard(ev('Монтаж', 'Причина\nмонтаж'))?.fault_cause).toBeNull()
  })
})

describe('lossReport', () => {
  const installers = [
    { id: 1, name: 'Арген', aliases: [], crew_id: 1 },
    { id: 2, name: 'Женя', aliases: [], crew_id: 1 },
    { id: 3, name: 'Вова', aliases: ['Владимир'], crew_id: 2 },
  ]
  const crews = [{ id: 1, name: 'Женя, Арген' }, { id: 2, name: 'Владимир' }]
  const trips = [
    trip({ order_no: 'A', crew_members: ['Арген', 'Женя'] }),
    trip({ order_no: 'B', crew_members: ['Арген'] }),
    trip({ order_no: 'C', crew_members: ['Женя'], scheduled_date: '2026-11-20' }),
    trip({ order_no: 'D', crew_members: ['Вова'] }),
    trip({ order_no: 'E', crew_members: ['Вова'] }),
    // доделка по A делал Вова — всё равно против бригады Аргена
    trip({ order_no: 'A', kind: 'rework', crew_members: ['Вова'], scheduled_date: '2026-11-12', fault_cause: 'install' }),
    trip({ order_no: 'A', kind: 'claim', crew_members: ['Арген'], scheduled_date: '2026-11-15', fault_cause: 'production' }),
    // рекламация по C уже в декабре — за периодом, но против ноябрьского монтажа
    trip({ order_no: 'C', kind: 'claim', crew_members: ['Женя'], scheduled_date: '2026-12-03' }),
    trip({ order_no: 'E', kind: 'rework', crew_members: ['Вова'], scheduled_date: '2026-11-25', fault_cause: 'measure' }),
    trip({ order_no: 'E', kind: 'rework', crew_members: ['Вова'], scheduled_date: '2026-11-26', status: 'canceled' }),
  ]
  const r = lossReport(trips, installers, crews, { from: '2026-11-01', to: '2026-11-30' })

  it('итог периода по причинам', () => {
    expect(r.total.followUps).toBe(3)
    expect(r.total.byCause).toEqual({ measure: 1, production: 1, install: 1, other: 0, unknown: 0 })
    expect(r.total.byKind.claim.production).toBe(1)
  })
  it('с первого раза по бригадам, хуже — сверху', () => {
    expect(r.crews.map(c => [c.name, c.installs, c.firstTime, c.firstTimePct])).toEqual([
      ['Арген + Женя', 3, 1, 33],
      ['Вова', 2, 1, 50],
    ])
    const argen = r.crews[0]
    expect(argen.followUps).toBe(3)
    expect(argen.byCause).toEqual({ measure: 0, production: 1, install: 1, other: 0, unknown: 1 })
  })
  it('без причины — только выезды периода', () => {
    expect(r.unclassified).toHaveLength(0)
    const dec = lossReport(trips, installers, crews, { from: '2026-12-01', to: '2026-12-31' })
    expect(dec.unclassified.map(t => t.order_no)).toEqual(['C'])
  })
  it('followUpsAfter: только позже монтажа и по тому же заказу', () => {
    expect(followUpsAfter(trips[0], trips.filter(t => t.kind !== 'install')).map(t => t.kind)).toEqual(['rework', 'claim'])
  })
})
