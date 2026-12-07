import type { SupabaseClient } from '@supabase/supabase-js'
import { inboxState, type InboxState } from '@/lib/crm/responseTimer'

// Состояние клиента из «Входящих» — одно правило для «Сегодня», «Входящих» и меток на карточках воронки.
export const BALL_DAYS = 3

export type InboxRow = {
  contact_id: number; name: string | null; waiting_since: string | null; missed_only: boolean | null
  last_in_at: string | null; last_reply_at: string | null; last_text: string | null; last_channel: string | null
  last_direction: 'in' | 'out' | null; last_author_kind: string | null; last_activity_at: string
  channels: { kind: string; value: string }[] | null
}

export type Person = {
  contact_id: number; name: string | null; state: InboxState; waiting_since: string | null; last_reply_at: string | null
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
    // «Мяч у клиента»: последнее слово наше (не бот), клиент молчит BALL_DAYS+ дней.
    const ball = r.last_direction === 'out' && r.last_author_kind !== 'bot' && state === 'none'
      && now - Date.parse(r.last_activity_at) >= BALL_DAYS * 86_400_000
    return {
      contact_id: r.contact_id, name: r.name, state, waiting_since: r.waiting_since, last_reply_at: r.last_reply_at,
      last_text: r.last_text, channel: r.last_channel, phone: phones[0] ?? null, phones,
      last_at: r.last_activity_at, fresh: !r.last_reply_at, ball,
    }
  })
}
