import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

type Row = Record<string, unknown>
const db = vi.hoisted(() => ({ rows: {} as Record<string, Record<string, unknown>[]> }))

function query(table: string) {
  const match: ((r: Row) => boolean)[] = []
  let bounds: [number, number] | null = null
  let single = false
  const run = () => {
    let v = (db.rows[table] ?? []).filter(r => match.every(f => f(r)))
    if (bounds) v = v.slice(bounds[0], bounds[1] + 1)
    return { data: single ? v[0] ?? null : v, error: null }
  }
  const q = {
    select: () => q,
    eq: (c: string, v: unknown) => { match.push(r => r[c] === v); return q },
    gte: (c: string, v: string) => { match.push(r => String(r[c]) >= v); return q },
    is: (c: string, v: unknown) => { match.push(r => (r[c] ?? null) === v); return q },
    in: (c: string, v: unknown[]) => { match.push(r => v.includes(r[c])); return q },
    order: () => q,
    limit: () => q,
    range: (a: number, b: number) => { bounds = [a, b]; return q },
    maybeSingle: () => { single = true; return q },
    then: (ok: (v: ReturnType<typeof run>) => unknown) => Promise.resolve(run()).then(ok),
  }
  return q
}

vi.mock('server-only', () => ({}))
vi.mock('@/lib/apiAuth', () => ({ requireRole: async () => 'buyer' }))
vi.mock('@/lib/getRole', () => ({
  getSessionUser: async () => ({ id: 'buyer' }),
  getRole: async () => 'buyer',
  isOwnerRole: () => false,
}))
vi.mock('@/lib/supabase-service', () => ({ createServiceClient: () => ({ from: query }) }))

import { GET, POST } from '@/app/api/purchasing/route'
import { POST as supplierOrder } from '@/app/api/purchasing/supplier-order/route'

const url = 'http://example.test/api/purchasing'
const order = (id: number, marks?: number[]) => ({
  id, custom_number: String(id), client_name: 'Тест', created_at: '2026-12-01', archived_at: null,
  notes: marks ? { material_needed_items: marks } : {},
  items: [
    { materialName: 'Прозрачное', thickness: 4, width: 1000, height: 1000, quantity: 1 },
    { materialName: 'Бронза', thickness: 6, width: 1000, height: 500, quantity: 2 },
  ],
})
const cut = (id: number, order_id: number, item_index: number) => ({ id, order_id, item_index, status: 'done', stage_key: 'cutting' })

beforeEach(() => {
  db.rows = {
    b2b_orders: [order(1, [0, 1, 1, 3]), order(2, [0, 1]), order(3), order(4), order(5)],
    production_tasks: [cut(11, 1, 0), cut(21, 2, 0), cut(22, 2, 1), cut(31, 3, 0), cut(51, 5, 0)],
    shop_purchase_requests: [
      { id: 1, b2b_order_id: 1, item_index: 0, status: 'need', created_at: '2026-12-01' },
      { id: 2, b2b_order_id: 1, item_index: 1, status: 'need', created_at: '2026-12-02' },
      { id: 3, b2b_order_id: 5, item_index: 1, status: 'ordered', created_at: '2026-12-03' },
    ],
  }
})

describe('/api/purchasing: частично нарезанный заказ', () => {
  it('показывает только явный остаток и не добавляет его в автозакупку; нормальные заказы не меняются', async () => {
    const res = await GET(new NextRequest(url))
    expect(res.status).toBe(200)
    const result = await res.json()
    expect(result.queue.map((o: Row) => o.id)).toEqual([1, 4, 5])
    expect(result.counts).toMatchObject({ active: 3, cut: 2, shopWaiting: 2, toOrder: 1 })
    expect(result.toOrderIds).toEqual([4])
    expect(result.queue[0]).toMatchObject({
      cut: false, shopWaiting: true, shopWaitingSince: '2026-12-02',
      partialShortages: [{ position: 2, material: 'Бронза 6 мм', pieces: 2, netM2: 1 }],
    })
    expect(result.queue[2].partialShortages).toHaveLength(1)
    expect(result.unknown.map((u: { orders: number[] }) => u.orders)).toEqual([[4], [4]])
  })

  it('не проставляет состояние всему заказу и не создаёт закупку для отдельной позиции', async () => {
    const send = (target: string, body: Row) =>
      new NextRequest(url + target, { method: 'POST', body: JSON.stringify(body) })
    expect((await POST(send('', { ids: [1, 4], state: 'in_stock' }))).status).toBe(409)
    expect((await supplierOrder(send('/supplier-order', { orderIds: [1], supplierName: 'Тест' }))).status).toBe(409)
  })
})
