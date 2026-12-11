import { NextResponse } from 'next/server'
import { requireOwner } from '@/lib/apiAuth'
import { getSessionUser } from '@/lib/getRole'
import { createServiceClient } from '@/lib/supabase-service'
import { sendMessage, personalSender, personalChannels, getChannels } from '@/lib/wazzup'
import { chatIdCandidates, cleanReply, pickTarget, replyEnabled, type ChatRow, type ContactChannel } from '@/lib/crm/reply'

// Ответ клиенту из «Входящих» через Wazzup (шаг C). Это отправка наружу: без CRM_REPLY_ENABLED=1
// маршрут ничего не шлёт (решение владельца — отдельным «да»). В amoCRM ничего не пишется;
// сообщение Wazzup само покажет в чате amo, как ответ менеджера из его интерфейса.
export async function POST(req: Request, { params }: { params: Promise<{ contactId: string }> }) {
  const guard = await requireOwner()
  if (guard instanceof NextResponse) return guard
  if (!replyEnabled()) return NextResponse.json({ error: 'Отправка из приложения выключена' }, { status: 403 })
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Нужно войти' }, { status: 401 })

  const id = Number((await params).contactId)
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Неверный клиент' }, { status: 400 })
  const body = (await req.json().catch(() => null)) as { text?: unknown; channel?: unknown } | null
  const only = typeof body?.channel === 'string' ? body.channel : null
  const text = cleanReply(body?.text)
  if (!text) return NextResponse.json({ error: 'Пустое или слишком длинное сообщение' }, { status: 400 })

  const sb = createServiceClient()
  const { data: chs, error: chErr } = await sb.from('contact_channels').select('kind, value').eq('contact_id', id)
  if (chErr) return NextResponse.json({ error: chErr.message }, { status: 500 })
  const candidates = chatIdCandidates(((chs ?? []) as ContactChannel[]).filter(c => !only || c.kind === only))
  if (candidates.length === 0) return NextResponse.json({ error: 'У клиента нет чата WhatsApp, Telegram или MAX' }, { status: 400 })

  let query = sb.from('avito_messages_raw')
    .select('channel_id, chat_id, chat_type, created_at')
    .in('chat_id', candidates)
  const sender = personalSender(user.id)
  if (sender) {
    const active = personalChannels(await getChannels().catch(() => null), sender)
    const ids = Object.values(active)
    if (!ids.length) return NextResponse.json({ error: 'Каналы вашего номера недоступны' }, { status: 503 })
    query = query.in('channel_id', ids)
  }
  if (only) query = query.eq('chat_type', only)
  const { data: rows, error: rErr } = await query.order('created_at', { ascending: false })
    .limit(20)
  if (rErr) return NextResponse.json({ error: rErr.message }, { status: 500 })
  const target = pickTarget((rows ?? []) as ChatRow[], only)
  if (!target) return NextResponse.json({ error: only ? 'В этот мессенджер клиент ещё не писал — выберите другой канал' : 'Клиент ещё не писал в мессенджер — ответить некуда' }, { status: 400 })

  let messageId: string | null = null
  try {
    const res = (await sendMessage(target.channelId, target.chatId, target.chatType, text)) as { messageId?: string }
    messageId = typeof res?.messageId === 'string' ? res.messageId : null
  } catch (e) {
    return NextResponse.json({ error: `Wazzup не принял сообщение: ${(e as Error).message.slice(0, 200)}` }, { status: 502 })
  }

  const { data: me } = await sb.from('users').select('name').eq('id', user.id).maybeSingle()
  // Тот же source и id, что у эха из вебхука Wazzup: строка в ленте одна, а не две.
  const { data, error } = await sb.from('activities').upsert({
    contact_id: id, kind: 'message', channel: target.chatType, direction: 'out', author_kind: 'manager',
    author_name: (me as { name: string | null } | null)?.name ?? user.email ?? 'Пользователь', author_user_id: user.id,
    text, meta: { sent_from: 'crm_inbox' },
    source: messageId ? 'wazzup' : 'app', external_id: messageId ?? `reply:${id}:${crypto.randomUUID()}`,
    occurred_at: new Date().toISOString(),
  }, { onConflict: 'source,external_id', ignoreDuplicates: true }).select('id')
  if (error) return NextResponse.json({ error: `Отправлено, но не записалось в ленту: ${error.message}`, sent: true }, { status: 500 })
  return NextResponse.json({ ok: true, messageId, written: (data ?? []).length })
}
