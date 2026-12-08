import { NextResponse } from 'next/server'
import { requireCrmActor, guardContact } from '@/lib/crm/crmActor'
import { getSessionUser } from '@/lib/getRole'
import { createServiceClient } from '@/lib/supabase-service'
import { replyEnabled } from '@/lib/crm/reply'
import { NOTE_BUCKET } from '@/lib/crm/noteFiles'
import { viaSupabaseProxy } from '@/lib/supabaseProxy'

// Вся переписка и звонки одного клиента — правая часть «Входящих». Ответить клиенту отсюда
// пока нельзя, менеджеры отвечают из amoCRM (решение 07.12). Действия (POST) меняют только
// нашу базу: ответственного у клиента и отметку «закрыто без ответа». В amoCRM ничего не пишется.

const PAGE = 300

export async function GET(req: Request, { params }: { params: Promise<{ contactId: string }> }) {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor

  const id = Number((await params).contactId)
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Неверный клиент' }, { status: 400 })
  const hidden = await guardContact(actor, id)
  if (hidden) return hidden
  const before = new URL(req.url).searchParams.get('before')

  const sb = createServiceClient()
  const [contact, channels, deals] = await Promise.all([
    sb.from('contacts').select('id, name, segment, owner_user_id, amo_contact_id, source_site, created_at, last_activity_at, owner:users!contacts_owner_user_id_fkey(name)').eq('id', id).maybeSingle(),
    sb.from('contact_channels').select('kind, value, label').eq('contact_id', id).order('id'),
    sb.from('deals').select('id, client_name, title, stage, lost_at, won_at, archived_at, amo_lead_id, system_of_record, created_at').eq('contact_id', id).order('created_at', { ascending: false }).limit(20),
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

  // Вложения примечаний лежат в закрытом хранилище: ссылка на час, через прокси приложения.
  type Att = { path?: string; uri?: string }
  const paths = (items ?? []).flatMap(i => (Array.isArray(i.attachments) ? (i.attachments as Att[]) : []).map(a => a.path).filter((p): p is string => !!p))
  if (paths.length) {
    const { data: signed } = await sb.storage.from(NOTE_BUCKET).createSignedUrls(paths, 3600)
    const url = new Map((signed ?? []).flatMap(s => (s.signedUrl && s.path ? [[s.path, viaSupabaseProxy(s.signedUrl)] as const] : [])))
    for (const i of items ?? []) if (Array.isArray(i.attachments)) i.attachments = (i.attachments as Att[]).map(a => (a.path ? { ...a, uri: url.get(a.path) } : a))
  }

  return NextResponse.json({
    contact: contact.data,
    channels: channels.data ?? [],
    deals: deals.error ? [] : (deals.data ?? []),
    // Новые снизу, как в мессенджере.
    items: (items ?? []).reverse(),
    hasMore: (items ?? []).length === PAGE,
    replyEnabled: replyEnabled(),
  })
}

type Action = { action: 'take' } | { action: 'assign'; userId: string | null } | { action: 'close'; note?: string }

// «Взять», «Закрепить за менеджером», «Закрыть без ответа». Каждое действие оставляет строку
// в ленте клиента (kind='system'): кто, что и когда сделал, видно в той же переписке.
// «Закрыто без ответа» пишется как исходящее от человека (direction='out', author_kind='manager'),
// поэтому сбрасывает ожидание тем же правилом crm_inbox, что и настоящий ответ.
export async function POST(req: Request, { params }: { params: Promise<{ contactId: string }> }) {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Нужно войти' }, { status: 401 })

  const id = Number((await params).contactId)
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Неверный клиент' }, { status: 400 })
  const body = (await req.json().catch(() => null)) as Action | null
  if (!body || !['take', 'assign', 'close'].includes(body.action)) {
    return NextResponse.json({ error: 'Неизвестное действие' }, { status: 400 })
  }
  const hidden = await guardContact(actor, id)
  if (hidden) return hidden
  // Закреплять и передавать клиентов — руководитель; менеджер свой клиент может только закрыть без ответа.
  if (body.action !== 'close' && !actor.seeAll) return NextResponse.json({ error: 'Передать клиента может руководитель' }, { status: 403 })

  const sb = createServiceClient()
  const { data: me } = await sb.from('users').select('name').eq('id', user.id).maybeSingle()
  const myName = (me as { name: string | null } | null)?.name ?? user.email ?? 'Пользователь'
  const now = new Date().toISOString()
  const event = (text: string, meta: Record<string, unknown>, asReply: boolean) => ({
    contact_id: id, kind: 'system', channel: null,
    direction: asReply ? 'out' : null, author_kind: asReply ? 'manager' : 'system',
    author_name: myName, author_user_id: user.id, text, meta,
    source: 'app', external_id: `${body.action}:${id}:${crypto.randomUUID()}`, occurred_at: now,
  })

  if (body.action === 'close') {
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 300) : ''
    const { data, error } = await sb.from('activities')
      .insert(event(note ? `Закрыто без ответа: ${note}` : 'Закрыто без ответа', { action: 'close' }, true)).select('id')
    if (error || !data?.length) return NextResponse.json({ error: error?.message ?? 'Не записалось' }, { status: 500 })
    return NextResponse.json({ ok: true })
  }

  const ownerId = body.action === 'take' ? user.id : body.userId
  let ownerName: string | null = null
  if (ownerId) {
    const { data: u } = await sb.from('users').select('name, active').eq('id', ownerId).maybeSingle()
    const target = u as { name: string | null; active: boolean | null } | null
    if (!target || target.active === false) return NextResponse.json({ error: 'Такого сотрудника нет' }, { status: 400 })
    ownerName = target.name
  }
  const { data: upd, error: uErr } = await sb.from('contacts')
    .update({ owner_user_id: ownerId, owner_source: 'app', updated_at: now }).eq('id', id).select('id')
  if (uErr) return NextResponse.json({ error: uErr.message }, { status: 500 })
  if (!upd?.length) return NextResponse.json({ error: 'Клиент не найден' }, { status: 404 })
  await sb.from('activities').insert(event(
    ownerId ? `Закреплён за: ${ownerName ?? 'сотрудник'}` : 'Снят ответственный',
    { action: body.action, owner_user_id: ownerId }, false,
  ))
  return NextResponse.json({ ok: true, owner: ownerId ? { id: ownerId, name: ownerName } : null })
}
