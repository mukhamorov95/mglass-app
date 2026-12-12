import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  source: vi.fn(),
  inbox: vi.fn(),
}))
vi.mock('@/lib/b2c/dealScope', () => ({ requireDealActor: mocks.actor }))
vi.mock('@/lib/supabase-service', () => ({ createServiceClient: mocks.source }))
vi.mock('@/lib/crm/clientSignals', () => ({ loadInboxPeople: mocks.inbox }))

import { GET } from '@/app/api/crm/today/route'

const url = 'https://example.test/api/crm/today'
const owner = 'manager-1'
const fixture = { data: [], error: null }
const tables = ['deals', 'deal_tasks', 'users', 'contact_reminders'] as const
const person = (contact_id: number, personOwner: string) => ({
  contact_id, owner: personOwner, state: 'waiting', ball: true,
  waiting_since: '2026-12-10T07:00:00Z', last_at: '2026-12-10T07:00:00Z',
})

describe('GET /api/crm/today', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.actor.mockResolvedValue({ userId: owner, seeAll: false })
  })

  it('starts independent reads before any one finishes and preserves manager scope', async () => {
    const started: string[] = []
    const calls: unknown[][] = []
    const finish = new Map<string, () => void>()
    mocks.source.mockReturnValue({
      from: (table: string) => {
        const builder = {
          select: () => builder, is: () => builder, order: () => builder, limit: () => builder, lte: () => builder,
          or: (...args: unknown[]) => { calls.push([table, 'or', ...args]); return builder },
          eq: (...args: unknown[]) => { calls.push([table, 'eq', ...args]); return builder },
          then: (resolve: (value: typeof fixture) => unknown) => {
            started.push(table)
            return new Promise<typeof fixture>(complete => finish.set(table, () => complete(fixture))).then(resolve)
          },
        }
        return builder
      },
    })
    mocks.inbox.mockImplementation(() => {
      started.push('inbox')
      return new Promise(resolve => finish.set('inbox', () => resolve([person(1, owner), person(2, 'other')])))
    })
    const response = GET(new Request(url))

    await vi.waitFor(() => expect(started.sort()).toEqual([...tables, 'inbox'].sort()))
    for (const complete of finish.values()) complete()
    const result = await response
    expect(result.status).toBe(200)
    const body = await result.json()
    expect(body.mine).toBe(true)
    expect(body.waiting.map((p: { contact_id: number }) => p.contact_id)).toEqual([1])
    expect(body.ball.map((p: { contact_id: number }) => p.contact_id)).toEqual([1])
    expect(calls).toContainEqual(['deals', 'or', `manager_id.eq.${owner},created_by.eq.${owner}`])
    expect(calls).toContainEqual(['contact_reminders', 'eq', 'assignee', owner])
  })

  it('returns an inbox error as a regular HTTP error instead of crashing the route', async () => {
    const builder = {
      select: () => builder, is: () => builder, eq: () => builder, order: () => builder,
      limit: () => builder, lte: () => builder, or: () => builder,
      then: (resolve: (value: typeof fixture) => unknown) => Promise.resolve(fixture).then(resolve),
    }
    mocks.source.mockReturnValue({ from: () => builder })
    mocks.inbox.mockRejectedValue(new Error('Synthetic inbox unavailable'))
    const response = await GET(new Request(url))
    expect(response.status).toBe(500)
    await expect(response.json()).resolves.toEqual({ error: 'Synthetic inbox unavailable' })
  })
})
