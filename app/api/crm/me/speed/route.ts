import { NextResponse } from 'next/server'
import { requireCrmActor } from '@/lib/crm/crmActor'
import { createServiceClient } from '@/lib/supabase-service'
import { responseStats, type Episode } from '@/lib/crm/responseStats'
import { mskDay, mskDayStart } from '@/lib/amoActivity'

// «Мои цифры» (20.11): скорость первого ответа самого менеджера и команда одной цифрой для сравнения.
// Свой — клиент закреплён за мной, или не закреплён ни за кем, а ответил я (как в разбивке РОПа).
// Чужих имён и строк не отдаём — только итог команды.
export async function GET(req: Request) {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor
  const day = new URL(req.url).searchParams.get('days') === '1'
  const now = Date.now()
  const since = new Date(day ? mskDayStart(mskDay(Math.floor(now / 1000))) * 1000 : now - 7 * 86_400_000).toISOString()

  const sb = createServiceClient()
  const eps = await sb.rpc('crm_response_episodes', { p_since: since })
  if (eps.error) return NextResponse.json({ error: eps.error.message }, { status: 500 })
  const rows = (eps.data ?? []) as (Episode & { contact_id: number })[]

  const ids = [...new Set(rows.map(e => e.contact_id))]
  const owner = new Map<number, string | null>()
  for (let i = 0; i < ids.length; i += 300) {
    const { data, error } = await sb.from('contacts').select('id, owner_user_id').in('id', ids.slice(i, i + 300))
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    for (const c of (data ?? []) as { id: number; owner_user_id: string | null }[]) owner.set(c.id, c.owner_user_id)
  }
  const mine = rows.filter(e => {
    const o = owner.get(e.contact_id) ?? null
    return o ? o === actor.userId : !!actor.name && e.replied_by === actor.name
  })
  const pick = (s: ReturnType<typeof responseStats>) =>
    ({ episodes: s.episodes, replied: s.replied, within: s.within, medianMin: s.medianMin, missedCalls: s.missedCalls, missedNoCallback: s.missedNoCallback })

  return NextResponse.json({
    days: day ? 1 : 7,
    mine: pick(responseStats(mine)),
    team: pick(responseStats(rows)),
    truncated: rows.length >= 1000,
    since,
  })
}
