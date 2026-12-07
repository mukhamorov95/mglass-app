import { NextResponse } from 'next/server'
import { requireOwner } from '@/lib/apiAuth'
import { createServiceClient } from '@/lib/supabase-service'

// Вся переписка и звонки одного клиента — правая часть «Входящих». Только чтение:
// ответить отсюда пока нельзя, менеджеры отвечают из amoCRM (решение 07.12).

const PAGE = 300

export async function GET(req: Request, { params }: { params: Promise<{ contactId: string }> }) {
  const guard = await requireOwner()
  if (guard instanceof NextResponse) return guard

  const id = Number((await params).contactId)
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Неверный клиент' }, { status: 400 })
  const before = new URL(req.url).searchParams.get('before')

  const sb = createServiceClient()
  const [contact, channels, deals] = await Promise.all([
    sb.from('contacts').select('id, name, segment, owner_user_id, amo_contact_id, created_at, last_activity_at').eq('id', id).maybeSingle(),
    sb.from('contact_channels').select('kind, value, label').eq('contact_id', id).order('id'),
    sb.from('deals').select('id, client_name, amo_lead_id, system_of_record').eq('contact_id', id).limit(20),
  ])
  if (contact.error) return NextResponse.json({ error: contact.error.message }, { status: 500 })
  if (!contact.data) return NextResponse.json({ error: 'Клиент не найден' }, { status: 404 })

  let q = sb.from('activities')
    .select('id, kind, channel, direction, author_kind, author_name, text, attachments, meta, source, occurred_at')
    .eq('contact_id', id)
    .order('occurred_at', { ascending: false })
    .limit(PAGE)
  if (before) q = q.lt('occurred_at', before)
  const { data: items, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({
    contact: contact.data,
    channels: channels.data ?? [],
    deals: deals.error ? [] : (deals.data ?? []),
    // Новые снизу, как в мессенджере.
    items: (items ?? []).reverse(),
    hasMore: (items ?? []).length === PAGE,
  })
}
