import { NextResponse } from 'next/server'
import { requireCrmActor } from '@/lib/crm/crmActor'
import { createServiceClient } from '@/lib/supabase-service'
import { inboxState, type InboxState } from '@/lib/crm/responseTimer'

// «Входящие» Э1: клиенты с последним событием за период, кто ждёт ответа — сверху.
// Пилот на владельце (концепция 07.12): клиенты ещё не закреплены за менеджерами,
// поэтому список целиком видит только владелец; менеджерам он откроется вместе
// с закреплением и проверкой доступа к сделке.

export type InboxRow = {
  contact_id: number
  name: string | null
  last_activity_at: string
  last_reply_at: string | null
  waiting_since: string | null
  last_in_at: string | null
  missed_only: boolean | null
  owner_user_id: string | null
  owner_name: string | null
  state: InboxState
  last_kind: string | null
  last_channel: string | null
  last_direction: 'in' | 'out' | null
  last_author_kind: string | null
  last_text: string | null
  last_meta: Record<string, unknown> | null
  channels: { kind: string; value: string; label: string | null }[]
}

export async function GET(req: Request) {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor

  const days = Math.min(Math.max(Number(new URL(req.url).searchParams.get('days')) || 14, 1), 90)
  const since = new Date(Date.now() - days * 86_400_000).toISOString()

  const sb = createServiceClient()
  const { data, error } = await sb.rpc('crm_inbox', { p_since: since, p_limit: 400 })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const now = new Date()
  // Пропущенный звонок без перезвона дольше 15 дней из «Входящих» уходит (решение владельца 07.12).
  const rows = ((data ?? []) as Omit<InboxRow, 'state'>[])
    .map(r => ({ ...r, state: inboxState(r, now) }))
    .filter(r => r.state !== 'stale')
    .filter(r => actor.seeAll || r.owner_user_id === actor.userId)
  // Сверху пропущенные звонки, за ними остальные ждущие (кто дольше ждёт — выше), потом все по свежести.
  const rank: Record<InboxState, number> = { missed: 0, waiting: 1, none: 2, stale: 3 }
  rows.sort((a, b) =>
    rank[a.state] - rank[b.state]
    || (a.waiting_since && b.waiting_since ? Date.parse(a.waiting_since) - Date.parse(b.waiting_since) : 0)
    || Date.parse(b.last_activity_at) - Date.parse(a.last_activity_at))
  return NextResponse.json({ rows, since, days, seeAll: actor.seeAll })
}
