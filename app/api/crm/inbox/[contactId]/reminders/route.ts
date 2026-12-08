import { NextResponse } from 'next/server'
import { requireCrmActor, guardContact } from '@/lib/crm/crmActor'
import { createServiceClient } from '@/lib/supabase-service'
import { parseTask } from '@/lib/crm/dealTasks'

// Напоминания по клиенту без сделки в приложении. Доступ — как к клиенту (guardContact):
// менеджер видит и ставит только своим клиентам. Пишет service-role после проверки; в amo ничего не уходит.

const COLS = 'id, contact_id, title, due_at, assignee, assignee_name, done_at, created_by_name, created_at'

async function gate(raw: string) {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return { error: actor }
  const id = Number(raw)
  if (!Number.isInteger(id) || id <= 0) return { error: NextResponse.json({ error: 'Неверный клиент' }, { status: 400 }) }
  const hidden = await guardContact(actor, id)
  if (hidden) return { error: hidden }
  return { actor, id, svc: createServiceClient() }
}

export async function GET(_req: Request, { params }: { params: Promise<{ contactId: string }> }) {
  const g = await gate((await params).contactId)
  if ('error' in g) return g.error
  const { data, error } = await g.svc.from('contact_reminders').select(COLS).eq('contact_id', g.id)
    .order('done_at', { ascending: false, nullsFirst: true }).order('due_at', { ascending: true }).limit(50)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ reminders: data ?? [] }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(req: Request, { params }: { params: Promise<{ contactId: string }> }) {
  const g = await gate((await params).contactId)
  if ('error' in g) return g.error
  const parsed = parseTask({ ...((await req.json().catch(() => ({}))) as Record<string, unknown>), kind: 'message' })
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  // Напоминание — ответственному за клиента; клиент без ответственного — тому, кто ставит.
  const { data: c } = await g.svc.from('contacts').select('owner_user_id').eq('id', g.id).maybeSingle()
  const assignee = (c as { owner_user_id: string | null } | null)?.owner_user_id ?? g.actor.userId
  const { data: who } = await g.svc.from('users').select('name').eq('id', assignee).maybeSingle()
  const { data, error } = await g.svc.from('contact_reminders').insert({
    contact_id: g.id, title: parsed.task.title, due_at: parsed.task.due_at,
    assignee, assignee_name: (who as { name: string | null } | null)?.name ?? null,
    created_by: g.actor.userId, created_by_name: g.actor.name,
  }).select(COLS).single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, reminder: data })
}

// { id, done: true } — сделано; { id, due_at } — перенести.
export async function PATCH(req: Request, { params }: { params: Promise<{ contactId: string }> }) {
  const g = await gate((await params).contactId)
  if ('error' in g) return g.error
  const b = (await req.json().catch(() => ({}))) as { id?: unknown; done?: unknown; due_at?: unknown }
  const rid = Number(b.id)
  if (!Number.isInteger(rid) || rid <= 0) return NextResponse.json({ error: 'Неверное напоминание' }, { status: 400 })
  let patch: Record<string, unknown>
  if (b.done === true) patch = { done_at: new Date().toISOString(), done_by: g.actor.userId }
  else if (typeof b.due_at === 'string') {
    const p = parseTask({ due_at: b.due_at, kind: 'message' })
    if (!p.ok) return NextResponse.json({ error: p.error }, { status: 400 })
    patch = { due_at: p.task.due_at }
  } else return NextResponse.json({ error: 'Нечего менять' }, { status: 400 })
  const { data, error } = await g.svc.from('contact_reminders').update(patch).eq('id', rid).eq('contact_id', g.id).select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data?.length) return NextResponse.json({ error: 'Напоминание не найдено' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
