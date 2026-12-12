import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { requireDealActor } from '@/lib/b2c/dealScope'
import { phoneKey } from '@/lib/b2c/phoneKey'
import { parseNewDeal, WON_STAGE } from '@/lib/crm/appDeals'
import { parseTask } from '@/lib/crm/dealTasks'
import { syncNextContact } from '@/lib/crm/dealTasksSync'
import { appStages, salesStatuses } from '@/lib/crm/pipelineFetch'

// CRM Р4а: «+ Новая сделка» из воронки. Сделка живёт только в приложении
// (system_of_record = 'app'); в amo ничего не пишется. Права — requireDealActor,
// как у всех сделок B2C; назначить другого ответственного может только тот, кто видит все сделки.
export async function POST(req: Request) {
  const actor = await requireDealActor()
  if (actor instanceof NextResponse) return actor
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>

  let stages: string[]
  try { stages = appStages((await salesStatuses())._embedded.statuses).filter(s => s !== WON_STAGE) }
  catch (e) { return NextResponse.json({ error: `amo не ответил: ${(e as Error).message.slice(0, 160)}` }, { status: 502 }) }

  const parsed = parseNewDeal(body, stages)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const d = parsed.deal
  // Правило 10.1: у новой сделки сразу есть следующий шаг.
  const next = parseTask((body.next ?? {}) as Record<string, unknown>)
  if (!next.ok) return NextResponse.json({ error: `Следующий шаг: ${next.error}` }, { status: 400 })
  const managerId = actor.seeAll && typeof body.manager_id === 'string' && body.manager_id ? body.manager_id : actor.userId

  const svc = createServiceClient()
  const { data: manager, error: managerError } = await svc.from('users').select('name').eq('id', managerId).maybeSingle()
  if (managerError || !manager) return NextResponse.json({ error: 'Проверьте выбранного ответственного.' }, { status: 400 })
  const pk = phoneKey(d.phone)
  let contactId: number | null = null
  // Из «Входящих» (10.3) клиент приходит явно; «Входящие» видит только владелец.
  const fromInbox = Number(body.contact_id) || null
  if (fromInbox && actor.seeAll) {
    const { data: c } = await svc.from('contacts').select('id').eq('id', fromInbox).maybeSingle()
    contactId = (c as { id: number } | null)?.id ?? null
  }
  if (!contactId && pk) {
    const { data: ch } = await svc.from('contact_channels').select('contact_id').in('kind', ['phone', 'whatsapp']).eq('value', pk).limit(1).maybeSingle()
    contactId = (ch as { contact_id: number } | null)?.contact_id ?? null
  }

  const now = new Date().toISOString()
  const { data, error } = await svc.from('deals').insert({
    client_name: d.client_name, phone: d.phone, phone_key: pk, title: d.title, product: d.product,
    price: d.price, tags: d.tags, source: d.tags[0], stage: d.stage, stage_changed_at: now,
    system_of_record: 'app', segment: 'b2c', contact_id: contactId,
    manager_id: managerId, created_by: actor.userId, created_by_name: actor.name,
  }).select('id').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const id = (data as { id: number }).id
  const writes = [
    svc.from('deal_stage_events').insert({ deal_id: id, from_stage: null, to_stage: d.stage, by_user: actor.userId, by_name: actor.name }),
    svc.from('deal_tasks').insert({
      deal_id: id, title: next.task.title, kind: next.task.kind, due_at: next.task.due_at,
      assignee: managerId, assignee_name: manager.name, created_by: actor.userId, created_by_name: actor.name,
    }),
    d.comment ? svc.from('deal_notes').insert({ deal_id: id, text: d.comment, author_id: actor.userId, author_name: actor.name }) : null,
  ].filter(Boolean)
  const results = await Promise.all(writes)
  await syncNextContact(svc, id)
  const failed = results.find(r => r && 'error' in r && r.error)
  if (failed?.error) return NextResponse.json({ ok: true, id, warning: `Сделка создана, но не записалось: ${failed.error.message}` })
  return NextResponse.json({ ok: true, id })
}
