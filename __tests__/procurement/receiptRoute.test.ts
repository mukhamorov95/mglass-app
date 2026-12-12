import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const f = vi.hoisted(() => ({
  auth: vi.fn(),
  guard: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  gt: vi.fn(),
  limit: vi.fn(),
  order: vi.fn(),
}))
vi.mock('@/lib/supabase-server', () => ({
  createClient: async () => ({ auth: { getUser: f.auth } }),
}))
vi.mock('@/lib/apiAuth', () => ({ requireRole: f.guard }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: f.from }) }))

import { GET } from '@/app/api/admin/purchase-orders/route'

const request = (query = '') => new NextRequest(`https://test.invalid/api/admin/purchase-orders${query}`)

beforeEach(() => {
  vi.resetAllMocks()
  f.auth.mockResolvedValue({ data: { user: { id: 'buyer-fixture' } } })
  f.guard.mockResolvedValue('buyer')
  f.from.mockImplementation(() => f)
  f.select.mockImplementation(() => f)
  f.eq.mockImplementation(() => f)
  f.gt.mockImplementation(() => f)
})

describe('single purchase order receipt evidence', () => {
  it('uses the existing admin visibility before querying the ledger', async () => {
    f.guard.mockResolvedValue(NextResponse.json({ error: 'Доступ запрещён' }, { status: 403 }))
    expect((await GET(request('?receiptFor=42'))).status).toBe(403)
    expect(f.guard).toHaveBeenCalledWith(['admin', 'ceo', 'buyer'])
    expect(f.from).not.toHaveBeenCalled()
  })

  it('only reads one positive purchase move for the exact document and does not infer a full receipt', async () => {
    f.limit.mockResolvedValue({ data: [{ id: 5 }], error: null })
    expect(await (await GET(request('?receiptFor=42'))).json()).toEqual({ hasLinkedReceipt: true })
    expect(f.from).toHaveBeenCalledExactlyOnceWith('inventory_moves')
    expect(f.select).toHaveBeenCalledWith('id')
    expect(f.eq.mock.calls).toEqual([['doc_type', 'purchase_order'], ['doc_id', '42'], ['reason', 'purchase']])
    expect(f.gt).toHaveBeenCalledWith('qty', 0)
    expect(f.limit).toHaveBeenCalledWith(1)
  })

  it('keeps no matching movement distinct from an unavailable ledger', async () => {
    f.limit.mockResolvedValueOnce({ data: [], error: null }).mockResolvedValueOnce({ data: null, error: { message: 'unavailable' } })
    expect(await (await GET(request('?receiptFor=42'))).json()).toEqual({ hasLinkedReceipt: false })
    expect((await GET(request('?receiptFor=42'))).status).toBe(500)
  })

  it('does not access the ledger for the ordinary board or a malformed ID', async () => {
    expect((await GET(request('?receiptFor=42.1'))).status).toBe(400)
    expect(f.from).not.toHaveBeenCalled()
    f.order.mockResolvedValue({ data: [{ id: 42, status: 'paid_ready' }], error: null })
    expect(await (await GET(request())).json()).toEqual([{ id: 42, status: 'paid_ready' }])
    expect(f.from).toHaveBeenCalledExactlyOnceWith('purchase_orders')
  })
})
