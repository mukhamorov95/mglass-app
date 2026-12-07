import type { SupabaseClient } from '@supabase/supabase-js'
import { inboxState, type InboxState } from '@/lib/crm/responseTimer'

// Состояние клиента из «Входящих» — одно правило для «Сегодня», «Входящих» и меток на карточках воронки.
export const BALL_DAYS = 3

// Последнее наше слово, после которого клиент должен ответить, — сообщение, а не звонок и не прощание.
// Замер 07.12 (30 дней): из 315 «наше последнее» 167 — исходящие звонки, часть сообщений — «❤», «Благодарю», «закрываю заявку».
const CLOSER = /^\s*(спасибо|благодар|до свидан|хорошего|всего доброго|ок\b|хорошо\b|поняла?\b)/i
const CLOSING = /закрываю\s+(ваш[уа]\s+)?(заявк|сделк)/i
export function isBallText(kind: string | null, text: string | null): boolean {
  if (kind !== 'message' || !text) return false
  const t0 = text.replace(/^МЕНЕДЖЕР:\s*/i, '')
  const t = t0
    .replace(/^[A-ZА-ЯЁ][^,\n]{0,29},\s*/, '')
    .replace(/^(добрый|доброе)\s+\S+[!.\s🤗]*/i, '')
  if (!/[a-zа-яё]{3}/i.test(t)) return false
  return !CLOSER.test(t0) && !CLOSER.test(t) && !CLOSING.test(t0)
}

export type InboxRow = {
  contact_id: number; name: string | null; owner_user_id: string | null; waiting_since: string | null; missed_only: boolean | null
  last_in_at: string | null; last_reply_at: string | null; last_text: string | null; last_channel: string | null
  last_direction: 'in' | 'out' | null; last_author_kind: string | null; last_activity_at: string; last_kind: string | null
  channels: { kind: string; value: string }[] | null
}

export type Person = {
  contact_id: number; name: string | null; owner: string | null; state: InboxState; waiting_since: string | null; last_reply_at: string | null
  last_text: string | null; channel: string | null; phone: string | null; phones: string[]; last_at: string; fresh: boolean
  ball: boolean
}

export async function loadInboxPeople(svc: SupabaseClient, now: number, days = 14, limit = 400): Promise<Person[]> {
  const since = new Date(now - days * 86_400_000).toISOString()
  const { data, error } = await svc.rpc('crm_inbox', { p_since: since, p_limit: limit })
  if (error) throw new Error(error.message)
  const nowD = new Date(now)
  return ((data ?? []) as InboxRow[]).map(r => {
    const state = inboxState(r, nowD)
    const phones = (r.channels ?? []).filter(c => c.kind === 'phone' || c.kind === 'whatsapp').map(c => c.value)
    // «Мяч у клиента»: последнее слово — наше сообщение (не бот, не звонок, не прощание), клиент молчит BALL_DAYS+ дней.
    const ball = r.last_direction === 'out' && r.last_author_kind !== 'bot' && state === 'none' && isBallText(r.last_kind, r.last_text)
      && now - Date.parse(r.last_activity_at) >= BALL_DAYS * 86_400_000
    return {
      contact_id: r.contact_id, name: r.name, owner: r.owner_user_id, state, waiting_since: r.waiting_since, last_reply_at: r.last_reply_at,
      last_text: r.last_text, channel: r.last_channel, phone: phones[0] ?? null, phones,
      last_at: r.last_activity_at, fresh: !r.last_reply_at, ball,
    }
  })
}
