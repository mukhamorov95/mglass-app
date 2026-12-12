import { NextResponse } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PATCH, POST } from '@/app/api/kp/route'

const m = vi.hoisted(() => {
  const actor = { userId: 'owner-1', name: 'Test', seeAll: false, role: 'manager' }
  const user = { id: actor.userId, email: 'test@example.invalid' }
  return {
    actor, user,
    deal: vi.fn(),
    findQuote: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    number: vi.fn(),
    requireDealActor: vi.fn(),
  }
})
vi.mock('@/lib/deals/smetaServer', () => ({ learnFromKpEdit: vi.fn() }))
vi.mock('@/lib/amoViewer', () => ({ checkLeadAccess: vi.fn(async () => ({ ok: true })) }))
vi.mock('@/lib/documents/documentNumber', () => ({ documentNumber: m.number }))
vi.mock('@/lib/b2c/dealScope', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/b2c/dealScope')>()
  return { ...actual, requireDealActor: m.requireDealActor }
})
vi.mock('@/lib/supabase-server', () => ({
  createClient: () => ({
    auth: { getUser: () => ({ data: { user: m.user } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => ({ data: { role: 'manager', name: 'Test' } }) }) }) }),
  }),
}))
vi.mock('@/lib/supabase-service', () => ({
  createServiceClient: () => ({
    from: (table: string) => {
      if (table === 'deals') return { select: () => ({ eq: m.deal }) }
      return { insert: m.insert, select: () => ({ eq: m.findQuote }), update: m.update }
    },
  }),
}))

const req = (body: Record<string, unknown>, method = 'POST') => new Request('http://localhost/api/kp', { method, body: JSON.stringify(body) })
const content = { title: 'Тестовое КП', items: [{ name: 'Пересчитанная душевая', sum: 110000 }], total: 110000 }
const allowDeal = () => ({ maybeSingle: () => ({ data: { created_by: 'owner-1', manager_id: null } }) })

describe('сохранение связанного черновика КП', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    m.number.mockResolvedValue('Т-101')
    m.requireDealActor.mockResolvedValue(m.actor)
    m.deal.mockImplementation(allowDeal)
    m.findQuote.mockReturnValue({ maybeSingle: () => ({ data: { manager_id: m.user.id } }) })
    m.insert.mockReturnValue({ select: () => ({ single: () => ({ data: { id: 973, number: 'Т-101' } }) }) })
    m.update.mockReturnValue({ eq: () => ({ error: null }) })
  })

  it('записывает native deal id и статус draft', async () => {
    const res = await POST(req({ content, deal_id: 42 }))
    expect(res.status).toBe(200)
    expect(m.deal).toHaveBeenCalledWith('id', 42)
    expect(m.insert).toHaveBeenCalledWith(expect.objectContaining({ deal_id: 42, status: 'draft', total: 110000 }))
  })

  it('возвращает 400 для некорректного id, не расходует номер КП и ничего не сохраняет', async () => {
    expect((await POST(req({ content, deal_id: '42' }))).status).toBe(400)
    expect(m.insert).not.toHaveBeenCalled()
    expect(m.number).not.toHaveBeenCalled()
  })

  it('не связывает КП со сделкой без доступа', async () => {
    m.deal.mockReturnValue({ maybeSingle: () => ({ data: { created_by: 'other', manager_id: null } }) })
    expect((await POST(req({ content, deal_id: 42 }))).status).toBe(404)
    expect(m.insert).not.toHaveBeenCalled()
    expect(m.number).not.toHaveBeenCalled()
  })

  it('уважает отказ в доступе к CRM и не создаёт дубликат', async () => {
    m.requireDealActor.mockResolvedValue(NextResponse.json({ error: 'Нет доступа' }, { status: 403 }))
    expect((await POST(req({ content, deal_id: 42 }))).status).toBe(403)
    expect(m.insert).not.toHaveBeenCalled()
  })

  it('оставляет обычное создание и существующее редактирование без перепривязки', async () => {
    expect((await POST(req({ content }))).status).toBe(200)
    expect(m.insert.mock.calls[0][0]).not.toHaveProperty('deal_id')
    expect((await PATCH(req({ id: 973, content, deal_id: 55 }, 'PATCH'))).status).toBe(200)
    expect(m.update.mock.calls[0][0]).not.toHaveProperty('deal_id')
    expect(m.deal).not.toHaveBeenCalled()
  })
})
