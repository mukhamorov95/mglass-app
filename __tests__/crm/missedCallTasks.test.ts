import { describe, expect, it } from 'vitest'
import { CALLBACK_TITLE, planCallbacks, type CallRow } from '@/lib/crm/missedCallTasks'

const call = (at: string, direction: string, talk = 0, contact_id = 1): CallRow => ({ contact_id, direction, occurred_at: at, meta: { talk_sec: talk } })
const deal = { id: 10, contact_id: 1, manager_id: 'u1' }

describe('planCallbacks', () => {
  it('пропущенный входящий → задача в открытой сделке клиента, срок — время звонка', () => {
    const p = planCallbacks([call('2026-12-07T10:00:00Z', 'in')], [deal], [])
    expect(p).toEqual([{ deal_id: 10, title: CALLBACK_TITLE, kind: 'call', due_at: '2026-12-07T10:00:00Z', assignee: 'u1', created_by_name: 'АТС' }])
  })
  it('после пропуска перезвонили или клиент дозвонился — задачи нет', () => {
    expect(planCallbacks([call('2026-12-07T10:00:00Z', 'in'), call('2026-12-07T10:05:00Z', 'out')], [deal], [])).toEqual([])
    expect(planCallbacks([call('2026-12-07T10:00:00Z', 'in'), call('2026-12-07T10:05:00Z', 'in', 30)], [deal], [])).toEqual([])
  })
  it('исходящий без ответа до пропуска не отменяет задачу', () => {
    expect(planCallbacks([call('2026-12-07T09:00:00Z', 'out'), call('2026-12-07T10:00:00Z', 'in')], [deal], [])).toHaveLength(1)
  })
  it('задача по этому пропуску уже есть — повторно не ставится; по старому пропуску — ставится', () => {
    const calls = [call('2026-12-07T10:00:00Z', 'in')]
    expect(planCallbacks(calls, [deal], [{ deal_id: 10, title: CALLBACK_TITLE, created_at: '2026-12-07T10:01:00+00:00' }])).toEqual([])
    expect(planCallbacks(calls, [deal], [{ deal_id: 10, title: CALLBACK_TITLE, created_at: '2026-12-07T09:00:00Z' }])).toHaveLength(1)
  })
  it('нет открытой сделки у клиента — ничего', () => {
    expect(planCallbacks([call('2026-12-07T10:00:00Z', 'in', 0, 2)], [deal], [])).toEqual([])
  })
})
