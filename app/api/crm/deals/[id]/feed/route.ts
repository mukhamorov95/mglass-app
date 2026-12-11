import { personalSender } from '@/lib/wazzup'
import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { canSeeDeal, requireDealActor } from '@/lib/b2c/dealScope'
import { phoneKey } from '@/lib/b2c/phoneKey'
import { isOwnerRole } from '@/lib/getRole'
import { replyEnabled } from '@/lib/crm/reply'
import { mergeFeed, feedCounts, type FeedActivity, type FeedStage } from '@/lib/crm/dealFeed'

// CRM 10.4: лента клиента в карточке сделки. Права — как у сделки (requireDealActor + canSeeDeal);
// service-role читает только после этой проверки. Клиент — deals.contact_id, у старых сделок без
// него — по телефону. Только чтение, в amo ничего не уходит.

const PAGE = 200
const ACT_COLS = 'id, kind, channel, direction, author_kind, author_name, text, attachments, meta, occurred_at'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await requireDealActor()
  if (actor instanceof NextResponse) return actor
  const id = Number((await params).id)
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Неверная сделка' }, { status: 400 })

  const svc = createServiceClient()
  const { data: deal } = await svc.from('deals').select('id, created_by, manager_id, contact_id, phone').eq('id', id).maybeSingle()
  if (!deal || !canSeeDeal(actor, deal)) return NextResponse.json({ error: 'Сделка не найдена' }, { status: 404 })

  let contactId = (deal.contact_id as number | null) ?? null
  let matchedBy: 'contact' | 'phone' | null = contactId ? 'contact' : null
  if (!contactId) {
    const pk = phoneKey(deal.phone)
    if (pk) {
      const { data: ch } = await svc.from('contact_channels').select('contact_id')
        .in('kind', ['phone', 'whatsapp']).eq('value', pk).limit(3)
      const ids = new Set((ch ?? []).map(row => Number(row.contact_id)))
      contactId = ids.size === 1 ? [...ids][0] : null
      if (contactId) matchedBy = 'phone'
    }
  }

  const [acts, stages, channels] = await Promise.all([
    svc.from('activities').select(ACT_COLS)
      .or(contactId ? `deal_id.eq.${id},contact_id.eq.${contactId}` : `deal_id.eq.${id}`)
      .in('kind', ['message', 'call', 'system']).order('occurred_at', { ascending: false }).limit(PAGE),
    svc.from('deal_stage_events').select('id, from_stage, to_stage, by_name, at').eq('deal_id', id).order('at').limit(200),
    contactId ? svc.from('contact_channels').select('kind').eq('contact_id', contactId) : null,
  ])
  const err = acts.error ?? stages.error
  if (err) return NextResponse.json({ error: err.message }, { status: 500 })

  const activities = (acts.data ?? []) as FeedActivity[]
  return NextResponse.json({
    contactId, matchedBy,
    viewerId: actor.userId, sender: personalSender(actor.userId),
    canReply: isOwnerRole(actor.role) && replyEnabled(),
    channels: (channels?.data ?? []).map(row => row.kind),
    entries: mergeFeed(activities, (stages.data ?? []) as FeedStage[]),
    counts: feedCounts(activities),
    // Показаны последние PAGE событий клиента; остальное — во «Входящих».
    truncated: activities.length === PAGE,
  }, { headers: { 'Cache-Control': 'no-store' } })
}
