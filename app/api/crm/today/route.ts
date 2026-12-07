import { NextResponse } from 'next/server'
import { isOwnerRole } from '@/lib/getRole'
import { requireDealActor } from '@/lib/b2c/dealScope'
import { createServiceClient } from '@/lib/supabase-service'
import { buildToday, type TodayDeal, type TodayTask } from '@/lib/crm/today'
import { inboxState } from '@/lib/crm/responseTimer'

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

  const [deals, tasks, users] = await Promise.all([
    q,
    svc.from('deal_tasks')
      .select('id, deal_id, title, kind, due_at, assignee_name, deal:deals!inner(system_of_record, lost_at, won_at, archived_at)')
      .is('done_at', null)
      .eq('deal.system_of_record', 'app').is('deal.lost_at', null).is('deal.won_at', null).is('deal.archived_at', null)
      .limit(5000),
    svc.from('users').select('id, name'),
  ])
  const err = deals.error ?? tasks.error ?? users.error
  if (err) return NextResponse.json({ error: err.message }, { status: 500 })

  const names = new Map((users.data ?? []).map(u => [u.id as string, (u.name as string) || null]))
  const rows: TodayDeal[] = ((deals.data ?? []) as DealRow[]).map(d => ({
    id: d.id, title: d.title, client_name: d.client_name, phone: d.phone, stage: d.stage,
    price: d.price == null ? null : Number(d.price),
    manager: d.manager_id ? names.get(d.manager_id) ?? null : null,
    created_at: d.created_at, updated_at: d.updated_at,
  }))
  const open: TodayTask[] = (tasks.data ?? []).map(t => ({
    id: t.id, deal_id: t.deal_id, title: t.title, kind: t.kind, due_at: t.due_at, assignee_name: t.assignee_name,
  }))
  const now = Date.now()
  const lists = buildToday(rows, open, now)

  type InboxRow = {
    contact_id: number; name: string | null; waiting_since: string | null; missed_only: boolean | null
    last_in_at: string | null; last_reply_at: string | null; last_text: string | null; last_channel: string | null; last_direction: 'in' | 'out' | null
    last_author_kind: string | null; last_activity_at: string; channels: { kind: string; value: string }[] | null
  }
  type Person = { contact_id: number; name: string | null; state: string; waiting_since: string | null; last_text: string | null; channel: string | null; phone: string | null; last_at: string; fresh: boolean }
  let waiting: Person[] | null = null
  // «Мяч у клиента»: последнее слово наше (не бот), клиент молчит 3+ дня — пора напомнить.
  let ball: Person[] | null = null
  if (isOwnerRole(actor.role)) {
    const since = new Date(now - 14 * 86_400_000).toISOString()
    const { data, error } = await svc.rpc('crm_inbox', { p_since: since, p_limit: 400 })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    const nowD = new Date(now)
    const people = ((data ?? []) as InboxRow[]).map(r => ({
      contact_id: r.contact_id, name: r.name, waiting_since: r.waiting_since, last_text: r.last_text, state: inboxState(r, nowD),
      channel: r.last_channel, phone: (r.channels ?? []).find(c => c.kind === 'phone' || c.kind === 'whatsapp')?.value ?? null,
      last_at: r.last_activity_at, fresh: !r.last_reply_at, _out: r.last_direction === 'out' && r.last_author_kind !== 'bot',
    }))
    const strip = (r: Person & { _out: boolean }): Person => { const { _out: _, ...rest } = r; void _; return rest }
    waiting = people
      .filter(r => r.state === 'missed' || r.state === 'waiting')
      .sort((a, b) => (a.state === b.state ? 0 : a.state === 'missed' ? -1 : 1)
        || (a.waiting_since ?? '').localeCompare(b.waiting_since ?? ''))
      .map(strip)
    ball = people
      .filter(r => r._out && r.state === 'none' && now - Date.parse(r.last_at) >= 3 * 86_400_000)
      .sort((a, b) => a.last_at.localeCompare(b.last_at))
      .map(strip)
  }

  return NextResponse.json({ ...lists, waiting, ball, seeAll: actor.seeAll, mine, openDeals: rows.length, at: new Date(now).toISOString() })
}
