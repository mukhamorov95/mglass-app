import { NextResponse } from 'next/server'
import { requireOwner } from '@/lib/apiAuth'
import { createServiceClient } from '@/lib/supabase-service'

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
  last_kind: string | null
  last_channel: string | null
  last_direction: 'in' | 'out' | null
  last_author_kind: string | null
  last_text: string | null
  last_meta: Record<string, unknown> | null
  channels: { kind: string; value: string; label: string | null }[]
}

export async function GET(req: Request) {
  const guard = await requireOwner()
  if (guard instanceof NextResponse) return guard

  const days = Math.min(Math.max(Number(new URL(req.url).searchParams.get('days')) || 14, 1), 90)
  const since = new Date(Date.now() - days * 86_400_000).toISOString()

  const sb = createServiceClient()
  const { data, error } = await sb.rpc('crm_inbox', { p_since: since, p_limit: 400 })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const rows = (data ?? []) as InboxRow[]
  // Ждущие — сверху, кто дольше ждёт, тот выше; остальные — по свежести.
  rows.sort((a, b) => {
    if (a.waiting_since && b.waiting_since) return Date.parse(a.waiting_since) - Date.parse(b.waiting_since)
    if (a.waiting_since) return -1
    if (b.waiting_since) return 1
    return Date.parse(b.last_activity_at) - Date.parse(a.last_activity_at)
  })
  return NextResponse.json({ rows, since, days })
}
