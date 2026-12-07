import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { canSeeDeal, requireDealActor } from '@/lib/b2c/dealScope'
import { syncNextContact } from '@/lib/crm/dealTasksSync'

// CRM 10.1: выполнить задачу (с результатом), перенести срок, вернуть в работу.
// { done: true, result } | { due_at } | { done: false }. Права — через сделку задачи.
export async function PATCH(req: Request, { params }: { params: Promise<{ taskId: string }> }) {
  const actor = await requireDealActor()
  if (actor instanceof NextResponse) return actor
  const id = Number((await params).taskId)
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Неверная задача' }, { status: 400 })
  const b = (await req.json().catch(() => ({}))) as { done?: unknown; result?: unknown; due_at?: unknown }

  const svc = createServiceClient()
  const { data: task } = await svc.from('deal_tasks').select('id, deal_id, done_at').eq('id', id).maybeSingle()
  if (!task) return NextResponse.json({ error: 'Задача не найдена' }, { status: 404 })
  const { data: deal } = await svc.from('deals').select('id, created_by, manager_id').eq('id', task.deal_id).maybeSingle()
  if (!deal || !canSeeDeal(actor, deal)) return NextResponse.json({ error: 'Задача не найдена' }, { status: 404 })

  const now = new Date().toISOString()
  let patch: Record<string, unknown>
  if (b.done === true) {
    patch = { done_at: now, done_by: actor.userId, result: typeof b.result === 'string' ? b.result.trim().slice(0, 1000) || null : null }
  } else if (b.done === false) {
    patch = { done_at: null, done_by: null }
  } else if (typeof b.due_at === 'string' && Number.isFinite(Date.parse(b.due_at))) {
    patch = { due_at: new Date(Date.parse(b.due_at)).toISOString() }
  } else {
    return NextResponse.json({ error: 'Нечего менять' }, { status: 400 })
  }
  const { data, error } = await svc.from('deal_tasks').update(patch).eq('id', id).select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data?.length) return NextResponse.json({ error: 'Задача не обновилась' }, { status: 409 })
  await syncNextContact(svc, task.deal_id)
  return NextResponse.json({ ok: true })
}
