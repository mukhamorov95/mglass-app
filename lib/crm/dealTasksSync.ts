import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'

// «Следующий контакт» сделки (deals.next_contact_at — его читает старая доска /deals)
// держим равным дню ближайшей невыполненной задачи, чтобы два экрана не спорили.
export async function syncNextContact(svc: SupabaseClient, dealId: number): Promise<void> {
  const { data } = await svc.from('deal_tasks').select('due_at').eq('deal_id', dealId).is('done_at', null)
    .order('due_at', { ascending: true }).limit(1).maybeSingle()
  const due = (data as { due_at: string } | null)?.due_at ?? null
  const day = due ? new Date(Date.parse(due) + 3 * 3600_000).toISOString().slice(0, 10) : null
  await svc.from('deals').update({ next_contact_at: day, updated_at: new Date().toISOString() }).eq('id', dealId)
}
