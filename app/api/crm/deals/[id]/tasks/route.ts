import { fillTaskNames } from '@/lib/crm/taskNames'
import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { canSeeDeal, requireDealActor, type DealActor } from '@/lib/b2c/dealScope'
import { parseTask } from '@/lib/crm/dealTasks'
import { syncNextContact } from '@/lib/crm/dealTasksSync'

// CRM 10.1: задачи сделки. Права — как у сделки: requireDealActor + canSeeDeal.
// Service-role пишет только после этих проверок; в amo ничего не уходит.

const TASK_COLS = 'id, deal_id, title, kind, due_at, assignee, assignee_name, done_at, result, created_by_name, created_at'

async function dealFor(actor: DealActor, raw: string) {
  const id = Number(raw)
  if (!Number.isInteger(id) || id <= 0) return { error: NextResponse.json({ error: 'Неверная сделка' }, { status: 400 }) }
  const svc = createServiceClient()
  const { data: deal } = await svc.from('deals').select('id, created_by, manager_id').eq('id', id).maybeSingle()
  if (!deal || !canSeeDeal(actor, deal)) return { error: NextResponse.json({ error: 'Сделка не найдена' }, { status: 404 }) }
  return { id, svc, deal }
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await requireDealActor()
  if (actor instanceof NextResponse) return actor
  const g = await dealFor(actor, (await params).id)
  if ('error' in g) return g.error
  const { data, error } = await g.svc.from('deal_tasks').select(TASK_COLS).eq('deal_id', g.id)
    .order('done_at', { ascending: false, nullsFirst: true }).order('due_at', { ascending: true }).limit(200)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ tasks: await fillTaskNames(g.svc, data ?? []) }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await requireDealActor()
  if (actor instanceof NextResponse) return actor
  const g = await dealFor(actor, (await params).id)
  if ('error' in g) return g.error
  const parsed = parseTask((await req.json().catch(() => ({}))) as Record<string, unknown>)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const t = parsed.task
  // По умолчанию дело на ответственном сделки; назначить другому может тот, кто видит все сделки.
  const assignee = actor.seeAll && t.assignee ? t.assignee : (g.deal.manager_id ?? actor.userId)
  const { data: who } = await g.svc.from('users').select('name').eq('id', assignee).maybeSingle()
  const { data, error } = await g.svc.from('deal_tasks').insert({
    deal_id: g.id, title: t.title, kind: t.kind, due_at: t.due_at,
    assignee, assignee_name: (who as { name: string | null } | null)?.name ?? null,
    created_by: actor.userId, created_by_name: actor.name,
  }).select(TASK_COLS).single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await syncNextContact(g.svc, g.id)
  return NextResponse.json({ ok: true, task: data })
}
