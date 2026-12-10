import { describe, it, expect, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { dealForLead, sourceLabel } from '@/lib/configurator/leadDeal'

type Call = { table: string; op: string; payload?: unknown; filters: [string, string, unknown][] }

// Подставная база: запоминает, что и куда писали; на select сделки отдаёт заранее заданные строки.
function fakeDb(existingDeals: { id: number }[] = []) {
  const calls: Call[] = []
  const from = (table: string) => {
    const c: Call = { table, op: 'select', filters: [] }
    calls.push(c)
    const q: Record<string, unknown> = {}
    const chain = () => q
    for (const m of ['select', 'order', 'limit', 'in']) q[m] = chain
    q.eq = (col: string, v: unknown) => { c.filters.push(['eq', col, v]); return q }
    q.is = (col: string, v: unknown) => { c.filters.push(['is', col, v]); return q }
    q.insert = (p: unknown) => { c.op = 'insert'; c.payload = p; return q }
    q.update = (p: unknown) => { c.op = 'update'; c.payload = p; return q }
    q.single = async () => ({ data: { id: 501 }, error: null })
    q.maybeSingle = async () => ({ data: null, error: null })
    q.then = (res: (v: unknown) => void) => res(table === 'deals' && c.op === 'select' ? { data: existingDeals, error: null } : { data: null, error: null })
    return q
  }
  return { calls, svc: { from } as never }
}

describe('dealForLead — заявка с сайта в CRM приложения', () => {
  const lead = { name: 'Тест', phone: '+7 (999) 123-45-67', source: 'site-pro', comment: 'Изделие: душевая\nСвязаться: WhatsApp' }

  it('новая заявка заводит сделку приложения с заметкой и следующим шагом', async () => {
    const { calls, svc } = fakeDb()
    const r = await dealForLead(svc, lead)
    expect(r).toEqual({ dealId: 501, created: true })
    const deal = calls.find(c => c.table === 'deals' && c.op === 'insert')!.payload as Record<string, unknown>
    expect(deal.system_of_record).toBe('app')
    expect(deal.segment).toBe('b2c')
    expect(deal.title).toBe('Заявка с mglass.pro')
    expect(deal.created_by_name).toBe('Сайт mglass.pro · квиз')
    const note = calls.find(c => c.table === 'deal_notes')!.payload as { text: string }
    expect(note.text).toContain('Связаться: WhatsApp')
    const task = calls.find(c => c.table === 'deal_tasks' && c.op === 'insert')!.payload as { title: string }
    expect(task.title).toBe('Связаться по заявке с сайта')
  })

  it('повтор с тем же телефоном — заметка в живую сделку приложения, второй сделки нет', async () => {
    const { calls, svc } = fakeDb([{ id: 77 }])
    const r = await dealForLead(svc, lead)
    expect(r).toEqual({ dealId: 77, created: false })
    expect(calls.some(c => c.table === 'deals' && c.op === 'insert')).toBe(false)
    const lookup = calls.find(c => c.table === 'deals' && c.op === 'select')!
    expect(lookup.filters).toContainEqual(['eq', 'system_of_record', 'app'])
    const note = calls.find(c => c.table === 'deal_notes')!.payload as { deal_id: number; text: string }
    expect(note.deal_id).toBe(77)
    expect(note.text.startsWith('Повторная заявка')).toBe(true)
  })

  it('«Перезвоните мне» из виджета: сделка и задача говорят, что ждут звонка', async () => {
    const { calls, svc } = fakeDb()
    await dealForLead(svc, { name: '', phone: '+7 (999) 123-45-67', source: 'widget-zerkala' })
    const deal = calls.find(c => c.table === 'deals' && c.op === 'insert')!.payload as Record<string, unknown>
    expect(deal.client_name).toBe('')
    expect(deal.title).toBe('Просят перезвонить — заявка с сайта')
    expect(deal.created_by_name).toBe('Сайт зеркал · «Перезвоните мне»')
    const task = calls.find(c => c.table === 'deal_tasks' && c.op === 'insert')!.payload as { title: string }
    expect(task.title).toBe('Перезвонить: клиент оставил номер на сайте')
  })

  it('подписи источников', () => {
    expect(sourceLabel('configurator-3d')).toBe('Сайт · 3D-конструктор')
    expect(sourceLabel('zerkala')).toBe('Сайт · zerkala')
  })
})
