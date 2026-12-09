import type { SupabaseClient } from '@supabase/supabase-js'
import type { DialogMsg } from '@/lib/ai-tools/avitoGuards'
import type { AmoDeal } from '@/lib/crm/amoLink'
import { amoDealsByPhones } from '@/lib/crm/amoLinkFetch'
import { dialogFromEvents, type QualEvent } from '@/lib/crm/ivanQualify'
import { formatClientContext, type AppDealLite } from '@/lib/crm/ivanContextFormat'

// Контекст клиента для Ивана (решение владельца 09.12.2026): вся переписка клиента по всем
// каналам за HISTORY_DAYS и его сделки — изделие, этап, ответственный. amoCRM — только GET.
export const HISTORY_DAYS = 60
export const HISTORY_MESSAGES = 60


// Чат Wazzup → клиент «Входящих». У WhatsApp id чата — номер 7XXXXXXXXXX, а в карточке
// клиента номер хранится последними 10 цифрами.
export async function contactForChat(svc: SupabaseClient, chatType: string, chatId: string): Promise<number | null> {
  const { data } = await svc.from('contact_channels').select('contact_id').eq('kind', chatType).eq('value', chatId).limit(1)
  const hit = (data as { contact_id: number }[] | null)?.[0]
  if (hit) return hit.contact_id
  const digits = chatId.replace(/\D/g, '')
  if (chatType !== 'whatsapp' || digits.length < 10) return null
  const { data: byPhone } = await svc.from('contact_channels').select('contact_id').in('kind', ['whatsapp', 'phone']).eq('value', digits.slice(-10)).limit(1)
  return (byPhone as { contact_id: number }[] | null)?.[0]?.contact_id ?? null
}

export async function contactHistory(svc: SupabaseClient, contactId: number, until?: string): Promise<DialogMsg[]> {
  let q = svc.from('activities').select('kind, direction, text, occurred_at').eq('contact_id', contactId).eq('kind', 'message')
    .gte('occurred_at', new Date(Date.now() - HISTORY_DAYS * 86_400_000).toISOString())
  if (until) q = q.lte('occurred_at', until)
  const { data, error } = await q.order('occurred_at', { ascending: false }).limit(HISTORY_MESSAGES * 2)
  if (error) throw new Error(error.message)
  return dialogFromEvents((data ?? []) as QualEvent[], HISTORY_MESSAGES)
}

export async function clientContext(svc: SupabaseClient, contactId: number): Promise<string> {
  const [{ data: deals }, { data: chans }] = await Promise.all([
    svc.from('deals').select('title, product, stage, address, lost_at, won_at, archived_at').eq('contact_id', contactId).order('updated_at', { ascending: false }).limit(5),
    svc.from('contact_channels').select('value').eq('contact_id', contactId).eq('kind', 'phone'),
  ])
  const phones = ((chans ?? []) as { value: string }[]).map(c => c.value)
  let amo: AmoDeal[] = []
  let amoError: string | null = null
  if (phones.length) {
    try { amo = (await amoDealsByPhones(phones)).deals } catch (e) { amoError = (e as Error).message }
  }
  return formatClientContext((deals ?? []) as AppDealLite[], amo, amoError)
}
