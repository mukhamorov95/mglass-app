import { NextResponse } from 'next/server'
import { requireCrmActor } from '@/lib/crm/crmActor'
import { createServiceClient } from '@/lib/supabase-service'

// «Клиенты» CRM: розничные клиенты (contacts) с каналами, ответственным и последним событием.
// Менеджер видит только закреплённых за ним (то же правило, что во «Входящих»).
export const runtime = 'nodejs'

export type ClientRow = {
  id: number
  name: string | null
  owner_user_id: string | null
  owner_name: string | null
  last_activity_at: string | null
  created_at: string
  channels: { kind: string; value: string }[]
}

const LIMIT = 300

export async function GET(req: Request) {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor
  const sp = new URL(req.url).searchParams
  const q = (sp.get('q') ?? '').trim().slice(0, 60)
  const view = sp.get('view') ?? 'all'
  const sb = createServiceClient()

  let ids: number[] | null = null
  if (q) {
    const digits = q.replace(/\D/g, '')
    const [byName, byChan] = await Promise.all([
      sb.from('contacts').select('id').eq('segment', 'b2c').ilike('name', `%${q.replace(/[%_]/g, '')}%`).limit(LIMIT),
      digits.length >= 4
        ? sb.from('contact_channels').select('contact_id').ilike('value', `%${digits.slice(-10)}%`).limit(LIMIT)
        : Promise.resolve({ data: [] as { contact_id: number }[], error: null }),
    ])
    if (byName.error || byChan.error) return NextResponse.json({ error: (byName.error ?? byChan.error)!.message }, { status: 500 })
    ids = [...new Set([...(byName.data ?? []).map(r => r.id as number), ...(byChan.data ?? []).map(r => r.contact_id as number)])]
    if (!ids.length) return NextResponse.json({ rows: [], counts: null, seeAll: actor.seeAll, limited: false })
  }

  const base = () => {
    let x = sb.from('contacts').select('id', { count: 'exact', head: true }).eq('segment', 'b2c')
    if (!actor.seeAll) x = x.eq('owner_user_id', actor.userId)
    return x
  }
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString()

  let query = sb.from('contacts')
    .select('id, name, owner_user_id, last_activity_at, created_at, contact_channels(kind, value)')
    .eq('segment', 'b2c')
    .order('last_activity_at', { ascending: false, nullsFirst: false })
    .limit(LIMIT)
  if (!actor.seeAll) query = query.eq('owner_user_id', actor.userId)
  else if (view === 'mine') query = query.eq('owner_user_id', actor.userId)
  else if (view === 'free') query = query.is('owner_user_id', null)
  if (view === 'week') query = query.gte('last_activity_at', weekAgo)
  if (ids) query = query.in('id', ids)

  const [list, all, mine, free, week, staff] = await Promise.all([
    query,
    base(),
    sb.from('contacts').select('id', { count: 'exact', head: true }).eq('segment', 'b2c').eq('owner_user_id', actor.userId),
    actor.seeAll ? sb.from('contacts').select('id', { count: 'exact', head: true }).eq('segment', 'b2c').is('owner_user_id', null) : Promise.resolve({ count: null }),
    base().gte('last_activity_at', weekAgo),
    sb.from('users').select('id, name'),
  ])
  if (list.error) return NextResponse.json({ error: list.error.message }, { status: 500 })
  const names = new Map(((staff.data ?? []) as { id: string; name: string | null }[]).map(u => [u.id, u.name]))
  const rows: ClientRow[] = ((list.data ?? []) as unknown as (Omit<ClientRow, 'owner_name' | 'channels'> & { contact_channels: { kind: string; value: string }[] | null })[])
    .map(({ contact_channels, ...r }) => ({ ...r, owner_name: r.owner_user_id ? names.get(r.owner_user_id) ?? null : null, channels: contact_channels ?? [] }))
  return NextResponse.json({
    rows,
    counts: { all: all.count ?? 0, mine: mine.count ?? 0, free: free.count, week: week.count ?? 0 },
    seeAll: actor.seeAll,
    limited: rows.length >= LIMIT,
  }, { headers: { 'Cache-Control': 'no-store' } })
}
