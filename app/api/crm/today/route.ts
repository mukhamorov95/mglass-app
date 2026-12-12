import { NextResponse } from 'next/server'
import { requireDealActor } from '@/lib/b2c/dealScope'
import { createServiceClient } from '@/lib/supabase-service'
import { buildToday, type TodayDeal, type TodayTask } from '@/lib/crm/today'
import { loadInboxPeople, type Person } from '@/lib/crm/clientSignals'

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

// CRM 10.2 «Сегодня». Service-role, поэтому видимость сделок задаём сами тем же правилом,
// что canSeeDeal: владелец и «видит всех» — все сделки, менеджер — созданные им или свои.
// «Ждут ответа» — из «Входящих», они пока только у владельца (клиенты не закреплены).

type DealRow = {
  id: number; title: string | null; client_name: string; phone: string; stage: string | null
  price: number | string | null; manager_id: string | null; created_by: string | null
  created_at: string; updated_at: string
}

export async function GET(req: Request) {
  const actor = await requireDealActor()
  if (actor instanceof NextResponse) return actor
  const mine = !actor.seeAll || new URL(req.url).searchParams.get('scope') === 'mine'

  const svc = createServiceClient()
  let q = svc.from('deals')
    .select('id, title, client_name, phone, stage, price, manager_id, created_by, created_at, updated_at')
    .eq('system_of_record', 'app').is('archived_at', null).is('lost_at', null).is('won_at', null)
    .order('created_at', { ascending: false }).limit(1000)
  if (mine) q = q.or(`manager_id.eq.${actor.userId},created_by.eq.${actor.userId}`)

  const now = Date.now()
  // Эти чтения независимы от списка сделок. Время фиксируем один раз для всех разделов.
  const dayEnd = new Date(Date.parse(`${new Date(now + 3 * 3600_000).toISOString().slice(0, 10)}T23:59:59+03:00`)).toISOString()
  let rq = svc.from('contact_reminders')
    .select('id, contact_id, title, due_at, assignee, assignee_name, contact:contacts(name, contact_channels(kind, value))')
    .is('done_at', null).lte('due_at', dayEnd).order('due_at', { ascending: true }).limit(300)
  if (mine) rq = rq.eq('assignee', actor.userId)

  const [deals, tasks, users, inbox, rem] = await Promise.all([
    q,
    svc.from('deal_tasks')
      .select('id, deal_id, title, kind, due_at, assignee, assignee_name, deal:deals!inner(system_of_record, lost_at, won_at, archived_at)')
      .is('done_at', null)
      .eq('deal.system_of_record', 'app').is('deal.lost_at', null).is('deal.won_at', null).is('deal.archived_at', null)
      .limit(5000),
    svc.from('users').select('id, name'),
    loadInboxPeople(svc, now).then(
      people => ({ ok: true as const, people }),
      error => ({ ok: false as const, error: errMsg(error) }),
    ),
    rq,
  ])
  const err = deals.error ?? tasks.error ?? users.error
  if (err) return NextResponse.json({ error: err.message }, { status: 500 })
  if (!inbox.ok) return NextResponse.json({ error: inbox.error }, { status: 500 })
  if (rem.error) return NextResponse.json({ error: rem.error.message }, { status: 500 })

  const names = new Map((users.data ?? []).map(u => [u.id as string, (u.name as string) || null]))
  const rows: TodayDeal[] = ((deals.data ?? []) as DealRow[]).map(d => ({
    id: d.id, title: d.title, client_name: d.client_name, phone: d.phone, stage: d.stage,
    price: d.price == null ? null : Number(d.price),
    manager: d.manager_id ? names.get(d.manager_id) ?? null : null,
    created_at: d.created_at, updated_at: d.updated_at,
  }))
  const open: TodayTask[] = (tasks.data ?? []).map(t => ({
    id: t.id, deal_id: t.deal_id, title: t.title, kind: t.kind, due_at: t.due_at, assignee_name: t.assignee_name || names.get(t.assignee) || null,
  }))
  const lists = buildToday(rows, open, now)

  // Менеджер видит только своих клиентов, как во «Входящих».
  const people = mine ? inbox.people.filter(p => p.owner === actor.userId) : inbox.people
  const waiting: Person[] = people
    .filter(r => r.state === 'missed' || r.state === 'waiting')
    .sort((a, b) => (a.state === b.state ? 0 : a.state === 'missed' ? -1 : 1)
      || (a.waiting_since ?? '').localeCompare(b.waiting_since ?? ''))
  const ball = people.filter(r => r.ball).sort((a, b) => a.last_at.localeCompare(b.last_at))

  type RemRow = { id: number; contact_id: number; title: string; due_at: string; assignee_name: string | null
    contact: { name: string | null; contact_channels: { kind: string; value: string }[] } | null }
  const reminders = ((rem.data ?? []) as unknown as RemRow[]).map(r => ({
    id: r.id, contact_id: r.contact_id, title: r.title, due_at: r.due_at, assignee_name: r.assignee_name,
    name: r.contact?.name ?? null, phone: r.contact?.contact_channels.find(c => c.kind === 'phone')?.value ?? null,
  }))

  return NextResponse.json({ ...lists, waiting, ball, reminders, seeAll: actor.seeAll, mine, openDeals: rows.length, at: new Date(now).toISOString() })
}
