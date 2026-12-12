import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextResponse } from 'next/server'

type Row = Record<string, unknown>
const db = vi.hoisted(() => ({ role: 'admin', user: '', rows: {} as Record<string, Record<string, unknown>[]>, writes: [] as string[] }))

function query(table: string) {
  const match: ((r: Row) => boolean)[] = []
  let insert: Row | null = null, update: Row | null = null
  let fields: string[] | null = null, single = false, size = 9999
  const run = () => {
    const rows = db.rows[table] ?? (db.rows[table] = [])
    let values = rows.filter(r => match.every(f => f(r))).slice(0, size)
    if (insert) {
      if (rows.some(r => r.id === insert!.id)) return { data: null, error: { code: '23505' } }
      const row = { status: 'open', ...insert }; rows.push(row); values = [row]; db.writes.push(table)
    }
    if (update) {
      for (const row of values) { Object.assign(row, update); db.writes.push(table) }
    }
    if (fields) values = values.map(r => Object.fromEntries(fields!.map(k => [k, r[k]])))
    return { data: single ? values[0] ?? null : values, error: null }
  }
  const q = {
    select: (cols: string) => { fields = cols.split(','); return q },
    insert: (row: Row) => { insert = row; return q },
    update: (row: Row) => { update = row; return q },
    eq: (c: string, v: unknown) => { match.push(r => r[c] === v); return q },
    in: (c: string, v: unknown[]) => { match.push(r => v.includes(r[c])); return q },
    or: () => { match.push(r => r.active !== false); return q },
    order: () => q,
    limit: (n: number) => { size = n; return q },
    maybeSingle: () => { single = true; return q },
    single: () => { single = true; return q },
    then: (ok: (v: ReturnType<typeof run>) => unknown) => Promise.resolve(run()).then(ok),
  }
  return q
}
vi.mock('@/lib/apiAuth', () => ({
  requirePageAccess: async () => db.role === 'partner' ? NextResponse.json({}, { status: 403 }) : db.role,
}))
vi.mock('@/lib/getRole', () => ({
  getSessionUser: async () => db.user ? { id: db.user } : null,
  isOwnerRole: (r: string) => r === 'admin' || r === 'ceo',
}))
vi.mock('@/lib/supabase-service', () => ({ createServiceClient: () => ({ from: query }) }))

import { GET, POST, PATCH } from '@/app/api/production/service-dispatch/route'

const owner = 'a1010101-0101-0101-0101-010101010101'
const worker = 'a2020202-0202-0202-0202-020202020202'
const other = 'a3030303-0303-0303-0303-030303030303'
const disabled = 'a4040404-0404-0404-0404-040404040404'
const partner = 'a5050505-0505-0505-0505-050505050505'
const noScope = 'a7070707-0707-0707-0707-070707070707'
const taskId = 'c1010101-0101-0101-0101-010101010101'
const otherTask = 'c2020202-0202-0202-0202-020202020202'
const draft = { id: taskId, deal_id: 1, assignee_id: worker, contact: 'Тест, 000', address: 'Тестовый адрес',
  due_on: '2026-12-12', items: [{ name: 'Чёрный магнит', quantity: 2 }, { name: 'Чёрный уплотнитель', quantity: 1 }], note: 'Замена' }
const send = (method: string, body: Row) => new Request('http://test/api/production/service-dispatch', { method, body: JSON.stringify(body) })
const login = (role: string, user: string) => { db.role = role; db.user = user }

beforeEach(() => {
  login('admin', owner); db.writes = []
  db.rows = {
    users: [
      { id: owner, role: 'admin', name: 'Владелец', active: true },
      { id: worker, role: 'production', name: 'Первый', active: true },
      { id: other, role: 'manager', name: 'Второй', active: true },
      { id: disabled, role: 'production', name: 'Отключён', active: false },
      { id: partner, role: 'partner', name: 'Партнёр', active: true },
      { id: noScope, role: 'buyer', name: 'Закупщик без цеха', active: true },
    ],
    deals: [
      { id: 1, system_of_record: 'app', won_at: '2026-10-01', order_no: 'M123', lost_at: null },
      { id: 2, system_of_record: 'app', won_at: null, lost_at: null },
      { id: 3, system_of_record: 'amo', won_at: '2026-10-01', lost_at: null },
    ],
    service_dispatch_tasks: [{ ...draft, id: otherTask, assignee_id: other, contact: 'Чужой номер', address: 'Чужой адрес', status: 'open' }],
  }
})

describe('сервисные отгрузки после продажи', () => {
  it('владелец назначает закрытой нативной сделке несколько точных позиций, повтор не дублирует', async () => {
    expect((await POST(send('POST', draft))).status).toBe(201)
    const again = await POST(send('POST', draft))
    expect(await again.json()).toMatchObject({ id: taskId, alreadySaved: true })
    expect(db.rows.service_dispatch_tasks.find(t => t.id === taskId)).toMatchObject({ order_no: 'M123', items: draft.items })
    expect(db.writes).toEqual(['service_dispatch_tasks'])
    expect(db.rows.deals[0].won_at).toBe('2026-10-01')
  })

  it('назначение не разрешено менеджеру, открытой/amo сделке, партнёру и отключённому сотруднику', async () => {
    login('manager', other)
    expect((await POST(send('POST', draft))).status).toBe(403)
    login('admin', owner)
    for (const b of [{ deal_id: 2 }, { deal_id: 3 }, { assignee_id: partner }, { assignee_id: disabled }, { assignee_id: noScope }]) {
      expect((await POST(send('POST', { ...draft, ...b }))).status).toBe(409)
    }
    const ownerList = await GET()
    expect((await ownerList.json()).staff.map((u: Row) => u.id)).toEqual([worker, other])
    expect(db.writes).toEqual([])
  })

  it('сотрудник видит только своё; блокер и выполнение пишутся только ему, история без ПДн', async () => {
    await POST(send('POST', draft))
    login('production', worker)
    const list = await GET()
    expect(list.headers.get('Cache-Control')).toBe('private, no-store')
    const result = await list.json()
    expect(result.tasks.map((t: Row) => t.id)).toEqual([taskId])
    expect(JSON.stringify(result)).not.toContain('Чужой адрес')
    expect(result.staff).toEqual([])
    expect((await PATCH(send('PATCH', { id: otherTask, status: 'done' }))).status).toBe(404)
    expect((await PATCH(send('PATCH', { id: taskId, status: 'blocked', blocker: '  ' }))).status).toBe(400)
    expect((await PATCH(send('PATCH', { id: taskId, status: 'blocked', blocker: 'Нет чёрных магнитов', address: 'Не менять' }))).status).toBe(200)
    expect(db.rows.service_dispatch_tasks[1]).toMatchObject({ status: 'blocked', blocker: 'Нет чёрных магнитов', address: draft.address })
    expect((await PATCH(send('PATCH', { id: taskId, status: 'done' }))).status).toBe(200)
    const completed = await (await GET()).json()
    expect(completed.tasks).toEqual([])
    expect(completed.done[0]).toMatchObject({ id: taskId })
    expect(completed.done[0]).not.toHaveProperty('address')
    expect(completed.done[0]).not.toHaveProperty('contact')
    expect(db.writes).toEqual(['service_dispatch_tasks', 'service_dispatch_tasks', 'service_dispatch_tasks'])
  })

  it('гейт не выдаёт записи без входа, партнёру или отключённому сотруднику', async () => {
    login('manager', '')
    expect((await GET()).status).toBe(401)
    login('partner', partner)
    expect((await GET()).status).toBe(403)
    login('production', disabled)
    expect((await GET()).status).toBe(403)
  })

  it('отклоняет невозможную дату и дробное количество', async () => {
    expect((await POST(send('POST', { ...draft, due_on: '2026-02-31' }))).status).toBe(400)
    expect((await POST(send('POST', { ...draft, items: [{ name: 'Магнит', quantity: 1.5 }] }))).status).toBe(400)
    expect(db.writes).toEqual([])
  })
})
