import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('@/lib/amoPeople', () => ({ getAmoUserNames: vi.fn() }))
vi.mock('@/lib/amocrm', () => ({ amoGetAll: vi.fn(), getDomain: vi.fn() }))
const m = vi.hoisted(() => ({ actor: vi.fn(), from: vi.fn() }))
vi.mock('@/lib/crm/crmActor', () => ({ requireCrmActor: m.actor }))
vi.mock('@/lib/supabase-service', () => ({ createServiceClient: () => ({ from: m.from }) }))
vi.mock('@/lib/crm/snapshots', () => ({ readSnapshot: async () => ({ at: 1, data: [] }), snapshotAt: async () => 1 }))
import { GET } from '@/app/api/crm/agenda/route'

const req = new Request('https://example.test/api/crm/agenda')
const q = {
  select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
  or: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn(), in: vi.fn(),
}
beforeEach(() => {
  vi.clearAllMocks()
  m.actor.mockResolvedValue({ userId: 'me', role: 'manager', seeAll: false })
  m.from.mockReturnValue(q)
  q.limit.mockResolvedValue({ data: [
    { id: 1, deal_id: 1, assignee: 'me', assignee_name: null },
    { id: 2, deal_id: 2, assignee: 'other', assignee_name: 'Другой' },
  ] })
  q.in.mockResolvedValue({ data: [{ id: 'me', name: 'Исполнитель' }] })
})
it('limits the agenda to accessible active deals and resolves missing names', async () => {
  const res = await GET(req)
  expect(res.status).toBe(200)
  expect(q.select).toHaveBeenCalledWith(expect.stringContaining('deals!inner'))
  for (const key of ['done_at', 'deals.archived_at', 'deals.won_at', 'deals.lost_at']) {
    expect(q.is).toHaveBeenCalledWith(key, null)
  }
  expect(q.eq).toHaveBeenCalledWith('assignee', 'me')
  expect(q.or).toHaveBeenCalledWith('manager_id.eq.me,created_by.eq.me', { referencedTable: 'deals' })
  expect(q.in).toHaveBeenCalledWith('id', ['me'])
  expect((await res.json()).rows).toEqual([expect.objectContaining({ who: 'Исполнитель', mine: true })])
})
it('retains the team view for supervisors', async () => {
  m.actor.mockResolvedValue({ userId: 'me', role: 'admin', seeAll: true })
  expect((await (await GET(req)).json()).rows).toHaveLength(2)
  expect(q.or).not.toHaveBeenCalled()
})
it('does not disclose database errors', async () => {
  q.limit.mockResolvedValue({ error: { message: 'private database details' } })
  const res = await GET(req)
  expect(res.status).toBe(502)
  expect(await res.text()).not.toContain('private')
})
