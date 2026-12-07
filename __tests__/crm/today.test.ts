import { describe, expect, it } from 'vitest'
import { buildToday, type TodayDeal, type TodayTask } from '@/lib/crm/today'

const NOW = Date.parse('2026-12-07T12:00:00+03:00')
const deal = (id: number, updated_at = '2026-12-01T10:00:00Z'): TodayDeal => ({
  id, title: null, client_name: `Клиент ${id}`, phone: '', stage: null, price: null, manager: null,
  created_at: '2026-12-01T10:00:00Z', updated_at,
})
const task = (id: number, deal_id: number, due_at: string): TodayTask => ({ id, deal_id, title: 'Позвонить', kind: 'call', due_at, assignee_name: null })

describe('buildToday', () => {
  it('раскладывает по спискам и сортирует по сроку', () => {
    const deals = [deal(1), deal(2), deal(3), deal(4)]
    const tasks = [
      task(10, 1, '2026-12-07T08:00:00Z'),   // 11:00 МСК — прошло
      task(11, 2, '2026-12-06T08:00:00Z'),   // вчера — прошло, раньше
      task(12, 3, '2026-12-07T14:00:00Z'),   // 17:00 сегодня
      task(13, 3, '2026-12-09T07:00:00Z'),   // будущее — ни в один список
    ]
    const r = buildToday(deals, tasks, NOW)
    expect(r.late.map(i => i.task!.id)).toEqual([11, 10])
    expect(r.today.map(i => i.task!.id)).toEqual([12])
    expect(r.noStep.map(i => i.deal.id)).toEqual([4])
  })

  it('сделка с шагом только в будущем — не «без шага»', () => {
    const r = buildToday([deal(1)], [task(1, 1, '2026-12-20T07:00:00Z')], NOW)
    expect(r).toEqual({ late: [], today: [], noStep: [] })
  })

  it('задача чужой или закрытой сделки не попадает никуда', () => {
    const r = buildToday([deal(1)], [task(1, 99, '2026-12-06T07:00:00Z')], NOW)
    expect(r.late).toEqual([])
    expect(r.noStep.map(i => i.deal.id)).toEqual([1])
  })

  it('без шага — сначала давно не трогали', () => {
    const r = buildToday([deal(1, '2026-12-05T00:00:00Z'), deal(2, '2026-11-20T00:00:00Z')], [], NOW)
    expect(r.noStep.map(i => i.deal.id)).toEqual([2, 1])
  })
})
