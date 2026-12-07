import { NextResponse } from 'next/server'
import { requireCrmActor, requireSeeAll } from '@/lib/crm/crmActor'
import { createServiceClient } from '@/lib/supabase-service'
import { silentChannels, type ChannelStat } from '@/lib/crm/channelHealth'
import { responseStats, statsByManager, type Episode } from '@/lib/crm/responseStats'
import { mskDay, mskDayStart } from '@/lib/amoActivity'

// Сводка над «Входящими»: какие живые каналы замолчали (шаг D) и скорость первого ответа
// за 7 дней (шаг E). Только для владельца, как и сами «Входящие» в пилоте.
export async function GET(req: Request) {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor
  const denied = requireSeeAll(actor)
  if (denied) return denied

  const sb = createServiceClient()
  // ?days=1 — с начала сегодняшнего дня МСК (для РОПа «за день»), по умолчанию — 7 дней.
  const day = new URL(req.url).searchParams.get('days') === '1'
  const now = Date.now()
  const since = new Date(day ? mskDayStart(mskDay(Math.floor(now / 1000))) * 1000 : now - 7 * 86_400_000).toISOString()
  const [health, eps] = await Promise.all([
    sb.rpc('crm_channel_health'),
    sb.rpc('crm_response_episodes', { p_since: since }),
  ])
  if (health.error) return NextResponse.json({ error: health.error.message }, { status: 500 })
  if (eps.error) return NextResponse.json({ error: eps.error.message }, { status: 500 })

  // Ответственный за клиента — для разбивки РОПа по менеджерам.
  const epRows = (eps.data ?? []) as (Episode & { contact_id: number })[]
  const ids = [...new Set(epRows.map(e => e.contact_id))]
  const owner = new Map<number, string | null>()
  for (let i = 0; i < ids.length; i += 300) {
    const { data, error } = await sb.from('contacts').select('id, owner:users!contacts_owner_user_id_fkey(name)').in('id', ids.slice(i, i + 300))
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    for (const c of (data ?? []) as unknown as { id: number; owner: { name: string | null } | null }[]) owner.set(c.id, c.owner?.name ?? null)
  }

  return NextResponse.json({
    byOwner: statsByManager(epRows.map(e => ({ ...e, owner: owner.get(e.contact_id) ?? null }))),
    days: day ? 1 : 7,
    silent: silentChannels((health.data ?? []) as ChannelStat[], new Date()),
    channels: ((health.data ?? []) as ChannelStat[]).map(c => ({ channel: c.channel, lastInAt: c.last_in_at })),
    stats: responseStats((eps.data ?? []) as Episode[]),
    // PostgREST отдаёт не больше 1000 строк: столько ровно — значит, обрезано, цифра неполная.
    truncated: (eps.data ?? []).length >= 1000,
    since,
  })
}
