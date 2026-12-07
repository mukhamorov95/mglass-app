import { NextResponse } from 'next/server'
import { requireCrmActor, requireSeeAll } from '@/lib/crm/crmActor'
import { createServiceClient } from '@/lib/supabase-service'
import { silentChannels, type ChannelStat } from '@/lib/crm/channelHealth'
import { responseStats, type Episode } from '@/lib/crm/responseStats'

// Сводка над «Входящими»: какие живые каналы замолчали (шаг D) и скорость первого ответа
// за 7 дней (шаг E). Только для владельца, как и сами «Входящие» в пилоте.
export async function GET() {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor
  const denied = requireSeeAll(actor)
  if (denied) return denied

  const sb = createServiceClient()
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString()
  const [health, eps] = await Promise.all([
    sb.rpc('crm_channel_health'),
    sb.rpc('crm_response_episodes', { p_since: since }),
  ])
  if (health.error) return NextResponse.json({ error: health.error.message }, { status: 500 })
  if (eps.error) return NextResponse.json({ error: eps.error.message }, { status: 500 })

  return NextResponse.json({
    silent: silentChannels((health.data ?? []) as ChannelStat[], new Date()),
    channels: ((health.data ?? []) as ChannelStat[]).map(c => ({ channel: c.channel, lastInAt: c.last_in_at })),
    stats: responseStats((eps.data ?? []) as Episode[]),
    // PostgREST отдаёт не больше 1000 строк: столько ровно — значит, обрезано, цифра неполная.
    truncated: (eps.data ?? []).length >= 1000,
    since,
  })
}
