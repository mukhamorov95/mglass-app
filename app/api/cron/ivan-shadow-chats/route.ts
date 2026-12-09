import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { runAvitoManager } from '@/lib/ai-tools/avitoManagerRuntime'
import { loadBotKnowledge, recordKnowledgeGap } from '@/lib/knowledge/aiKnowledge'
import { priceRangeForDialog } from '@/lib/avito/priceRange'
import { quickCalc } from '@/lib/quickCalc'
import { isShadowMode, clientTurns, SHADOW_CHAT_TYPES, type ChatMsg } from '@/lib/avito/shadow'
import { markAgentRun } from '@/lib/agentMemory'
import { contactForChat, contactHistory, clientContext } from '@/lib/crm/ivanContext'

export const maxDuration = 300

// Тень Ивана на переписках сделок amoCRM (решение владельца 08.12.2026): «Иван — не
// только Авито, а менеджер по продажам; пусть учится и на сделках amoCRM, сохраняет,
// но клиентам ничего не пишет». Только чтение: из этого крона не уходит ни одного
// сообщения клиенту и ни одного запроса в amoCRM.

const WINDOW_MS = 3 * 3_600_000      // берём ходы клиентов за последние 3 часа
const HISTORY_MS = 3 * 86_400_000    // запасной контекст, если клиент не найден во «Входящих»
const MAX_DRAFTS = 12                // потолок черновиков за прогон (цена модели)

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }
  const svc = createServiceClient()
  if (!(await isShadowMode(svc))) return NextResponse.json({ ok: true, shadow: false })

  const now = Date.now()
  const since = new Date(now - WINDOW_MS).toISOString()
  const { data: recent } = await svc.from('avito_messages_raw')
    .select('chat_id, chat_type').eq('direction', 'incoming').eq('message_type', 'text')
    .in('chat_type', [...SHADOW_CHAT_TYPES]).gte('received_at', since)
    .order('received_at', { ascending: false }).limit(300)
  const chats = new Map<string, string>()
  for (const r of (recent ?? []) as { chat_id: string; chat_type: string }[]) if (!chats.has(r.chat_id)) chats.set(r.chat_id, r.chat_type)

  const stat = { chats: chats.size, drafted: 0, skipped: 0, errors: 0, replies_attached: 0 }
  let knowledge: string | null = null
  const histSince = new Date(now - HISTORY_MS).toISOString()

  for (const [chatId, chatType] of chats) {
    if (stat.drafted >= MAX_DRAFTS) break
    const [{ data: inc }, { data: out }, { data: done }] = await Promise.all([
      svc.from('avito_messages_raw').select('received_at, text').eq('chat_id', chatId).eq('direction', 'incoming')
        .gte('received_at', histSince).order('received_at', { ascending: false }).limit(60),
      svc.from('wazzup_outgoing_messages').select('sent_at, text').eq('chat_id', chatId)
        .gte('sent_at', histSince).order('sent_at', { ascending: false }).limit(60),
      svc.from('ivan_shadow_drafts').select('client_at').eq('source', 'chat').eq('chat_id', chatId).gte('client_at', since),
    ])
    const msgs: ChatMsg[] = [
      ...((inc ?? []) as { received_at: string; text: string | null }[]).map(m => ({ at: m.received_at, dir: 'in' as const, text: m.text ?? '' })),
      ...((out ?? []) as { sent_at: string; text: string | null }[]).map(m => ({ at: m.sent_at, dir: 'out' as const, text: m.text ?? '' })),
    ]
    const drafted = new Set(((done ?? []) as { client_at: string }[]).map(d => Date.parse(d.client_at)))
    const turns = clientTurns(msgs, now).filter(t => Date.parse(t.at) >= now - WINDOW_MS && !drafted.has(Date.parse(t.at)))
    // Клиент «Входящих» найден — Иван видит всю его переписку за 60 дней и сделки
    // (решение владельца 09.12.2026). Не найден — как раньше, переписка этого чата за 3 дня.
    const contactId = turns.length ? await contactForChat(svc, chatType, chatId) : null
    let context: string | null = null
    for (const t of turns) {
      if (stat.drafted >= MAX_DRAFTS) break
      try {
        knowledge ??= await loadBotKnowledge(svc)
        let history = t.history
        if (contactId) {
          context ??= await clientContext(svc, contactId)
          const full = await contactHistory(svc, contactId, t.at)
          if (full.at(-1)?.from === 'client') history = full
        }
        const range = await priceRangeForDialog(history, {}, false, quickCalc)
        const turn = await runAvitoManager(history, {}, { knowledge, priceRange: range, context })
        const { error } = await svc.from('ivan_shadow_drafts').insert({
          source: 'chat', chat_id: chatId, chat_type: chatType, client_at: t.at,
          client_text: t.text.slice(0, 2000), draft: turn.reply, manager_reply: t.managerReply?.slice(0, 2000) ?? null,
          price_low: range?.low ?? null, price_high: range?.high ?? null,
          needs_human: turn.needs_human, flags: turn.flags,
        })
        if (error) { stat.skipped++; continue }   // гонка двух прогонов — уникальный индекс
        if (turn.knowledge_gap) await recordKnowledgeGap(svc, { question: turn.knowledge_gap, source: 'shadow-chat' })
        stat.drafted++
      } catch { stat.errors++ }
    }
  }

  // Менеджер ответил позже, чем писался черновик, — дописываем его ответ для сравнения.
  const { data: open } = await svc.from('ivan_shadow_drafts').select('id, chat_id, client_at')
    .eq('source', 'chat').is('manager_reply', null).gte('client_at', new Date(now - 2 * 86_400_000).toISOString()).limit(100)
  for (const d of (open ?? []) as { id: number; chat_id: string; client_at: string }[]) {
    const { data: reply } = await svc.from('wazzup_outgoing_messages').select('text')
      .eq('chat_id', d.chat_id).gt('sent_at', d.client_at).not('text', 'is', null)
      .order('sent_at', { ascending: true }).limit(1).maybeSingle()
    const text = (reply as { text: string | null } | null)?.text
    if (text) {
      await svc.from('ivan_shadow_drafts').update({ manager_reply: text.slice(0, 2000) }).eq('id', d.id)
      stat.replies_attached++
    }
  }

  if (stat.drafted || stat.errors) {
    await markAgentRun('ivan', stat.errors ? 'warn' : 'info',
      `Тень на переписках amoCRM: ${stat.drafted} черновиков${stat.errors ? `, ошибок ${stat.errors}` : ''}`, { name: 'Иван' })
  }
  return NextResponse.json({ ok: true, ...stat })
}
