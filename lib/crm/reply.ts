// Ответ клиенту из «Входящих» (Э1, шаг C) — чистая часть.
// Отправка наружу выключена, пока владелец отдельно не скажет «да»: флаг CRM_REPLY_ENABLED=1.
// Ответ уходит в тот же чат Wazzup, откуда клиент писал последним: WhatsApp, Telegram или MAX.

export type ContactChannel = { kind: string; value: string }
export type ChatRow = { channel_id: string | null; chat_id: string | null; chat_type: string | null; created_at: string }
export type ReplyTarget = { channelId: string; chatId: string; chatType: string }

export const MAX_REPLY = 4000

export function replyEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.CRM_REPLY_ENABLED === '1'
}

/** Как чаты клиента записаны у Wazzup: WhatsApp — номером с кодом страны, остальное — как есть. */
export function chatIdCandidates(channels: ContactChannel[]): string[] {
  const out = new Set<string>()
  for (const c of channels) {
    if (c.kind === 'whatsapp' && /^\d{10}$/.test(c.value)) {
      out.add(`7${c.value}`); out.add(`8${c.value}`); out.add(c.value)
    } else if (c.kind === 'telegram' || c.kind === 'max') {
      out.add(c.value)
    }
  }
  return [...out]
}

const CLIENT_CHATS = new Set(['whatsapp', 'telegram', 'max'])

/** Последний личный чат клиента, где есть канал Wazzup; группы и Авито сюда не попадают. `only` — канал, выбранный менеджером. */
export function pickTarget(rows: ChatRow[], only?: string | null): ReplyTarget | null {
  const ok = rows
    .filter(r => r.channel_id && r.chat_id && r.chat_type && CLIENT_CHATS.has(r.chat_type) && (!only || r.chat_type === only))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
  return ok ? { channelId: ok.channel_id!, chatId: ok.chat_id!, chatType: ok.chat_type! } : null
}

export function cleanReply(text: unknown): string | null {
  if (typeof text !== 'string') return null
  const t = text.replace(/\r\n/g, '\n').trim()
  return t && t.length <= MAX_REPLY ? t : null
}
