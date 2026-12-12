import { NextResponse } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ actor: vi.fn(), rpc: vi.fn(), from: vi.fn() }))
vi.mock('@/lib/b2c/dealScope', () => ({ requireDealActor: mocks.actor }))
vi.mock('@/lib/supabase-service', () => ({ createServiceClient: () => ({ rpc: mocks.rpc, from: mocks.from }) }))
import { GET } from '@/app/api/crm/inbox/urgent-count/route'

const NOW = new Date('2026-12-14T09:15:00+03:00') // понедельник
const row = (id: number, waiting: string | null, missed: boolean, owner = 'seller', last = waiting) => ({
  contact_id: id, waiting_since: waiting, missed_only: missed, last_in_at: last, owner_user_id: owner,
  last_activity_at: last ?? NOW.toISOString(), last_direction: 'in', last_reply_at: null,
  name: `Не возвращать имя ${id}`, channels: [],
})
const rows = [
  row(1, '2026-12-14T09:00:00+03:00', false), // ровно 15 минут
  row(2, '2026-12-14T09:01:00+03:00', false), // 14 минут
  row(3, '2026-12-14T09:14:00+03:00', true), // пропущенный сразу
  row(4, '2026-12-11T18:01:00+03:00', false), // после закрытия в пятницу: выходные не входят, в пн 15 минут
  row(5, '2026-11-27T09:14:00+03:00', true, 'seller', '2026-11-27T09:14:00+03:00'), // устаревший пропущенный
  row(6, '2026-12-14T09:00:00+03:00', false, 'another-seller'),
  row(7, null, false),
]

describe('GET /api/crm/inbox/urgent-count', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    mocks.actor.mockResolvedValue({ userId: 'seller', seeAll: false })
    mocks.rpc.mockResolvedValue({ data: rows, error: null })
  })
  afterEach(() => { vi.useRealTimers() })

  it('counts only a manager’s clients, observes the exact work-minute threshold and reads only inbox', async () => {
    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toStrictEqual({ count: 3 })
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
    expect(mocks.rpc).toHaveBeenCalledOnce()
    expect(mocks.rpc).toHaveBeenCalledWith('crm_inbox', { p_since: '2026-11-30T06:15:00.000Z', p_limit: 400 })
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('uses the existing actor visibility of owners and managers with the see-all flag', async () => {
    mocks.actor.mockResolvedValue({ userId: 'seller', seeAll: true })
    expect(await (await GET()).json()).toStrictEqual({ count: 4 })
  })

  it('does not count weekends or time before start of day for a waiting message', async () => {
    vi.setSystemTime(new Date('2026-12-14T09:14:00+03:00'))
    expect(await (await GET()).json()).toStrictEqual({ count: 1 })
  })

  it.each([401, 403])('passes %s through before touching data', async status => {
    const rejected = NextResponse.json({ error: 'Доступ запрещён' }, { status })
    mocks.actor.mockResolvedValue(rejected)
    expect(await GET()).toBe(rejected)
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('does not hide source errors behind a false zero', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'Inbox unavailable' } })
    const res = await GET()
    expect(res.status).toBe(500)
    expect(await res.json()).toStrictEqual({ error: 'Inbox unavailable' })
  })
})
