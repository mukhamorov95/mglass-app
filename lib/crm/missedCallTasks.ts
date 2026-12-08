// CRM 20.4: пропущенный входящий → задача «Перезвонить» в открытой сделке приложения этого
// клиента. Чистая часть решает, кому ставить; серверная (missedCallTasksRun) читает и пишет.
// Задача не ставится, если клиенту уже перезвонили или он сам дозвонился после пропуска,
// и если такая задача по этому пропуску уже есть (повторный проход ничего не дублирует).

import type { SupabaseClient } from '@supabase/supabase-js'

export const CALLBACK_TITLE = 'Перезвонить: пропущенный звонок'
export const WINDOW_HOURS = 2

export type CallRow = { contact_id: number; direction: string | null; occurred_at: string; meta: Record<string, unknown> | null }
export type OpenDeal = { id: number; contact_id: number; manager_id: string | null }
export type ExistingTask = { deal_id: number; title: string; created_at: string }
export type NewTask = { deal_id: number; title: string; kind: 'call'; due_at: string; assignee: string | null; created_by_name: string }

const talk = (c: CallRow) => Number(c.meta?.talk_sec ?? 0)
export const isMissed = (c: CallRow) => c.direction === 'in' && talk(c) === 0

export function planCallbacks(calls: CallRow[], deals: OpenDeal[], tasks: ExistingTask[]): NewTask[] {
  const byContact = new Map<number, CallRow[]>()
  for (const c of calls) byContact.set(c.contact_id, [...(byContact.get(c.contact_id) ?? []), c])
  const out: NewTask[] = []
  for (const [contactId, list] of byContact) {
    const missed = list.filter(isMissed).sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at))[0]
    if (!missed) continue
    const t = Date.parse(missed.occurred_at)
    // После пропуска был разговор или наш исходящий — перезванивать уже не нужно.
    if (list.some(c => Date.parse(c.occurred_at) > t && (c.direction === 'out' || talk(c) > 0))) continue
    for (const d of deals.filter(x => x.contact_id === contactId)) {
      if (tasks.some(x => x.deal_id === d.id && x.title === CALLBACK_TITLE && Date.parse(x.created_at) >= t)) continue
      out.push({ deal_id: d.id, title: CALLBACK_TITLE, kind: 'call', due_at: missed.occurred_at, assignee: d.manager_id, created_by_name: 'АТС' })
    }
  }
  return out
}

export async function missedCallTasksRun(sb: SupabaseClient, now = Date.now()): Promise<{ created: number; dealIds: number[] }> {
  const since = new Date(now - WINDOW_HOURS * 3600_000).toISOString()
  const { data: calls, error } = await sb.from('activities').select('contact_id, direction, occurred_at, meta')
    .eq('kind', 'call').gte('occurred_at', since).limit(2000)
  if (error) throw new Error(`activities: ${error.message}`)
  const rows = (calls ?? []) as CallRow[]
  const contactIds = [...new Set(rows.filter(isMissed).map(c => c.contact_id))]
  if (!contactIds.length) return { created: 0, dealIds: [] }

  // Сделка приложения связана с клиентом напрямую или через телефон (старые сделки без contact_id).
  const { data: chans, error: chErr } = await sb.from('contact_channels').select('contact_id, value')
    .in('contact_id', contactIds).in('kind', ['phone', 'whatsapp'])
  if (chErr) throw new Error(`contact_channels: ${chErr.message}`)
  const byPhone = new Map(((chans ?? []) as { contact_id: number; value: string }[]).map(c => [c.value, c.contact_id]))
  const cols = 'id, contact_id, phone_key, manager_id'
  const base = () => sb.from('deals').select(cols).eq('system_of_record', 'app')
    .is('archived_at', null).is('lost_at', null).is('won_at', null)
  const [byId, byKey] = await Promise.all([
    base().in('contact_id', contactIds),
    byPhone.size ? base().in('phone_key', [...byPhone.keys()]) : Promise.resolve({ data: [], error: null }),
  ])
  const dErr = byId.error ?? byKey.error
  if (dErr) throw new Error(`deals: ${dErr.message}`)
  const deals = new Map<number, OpenDeal>()
  for (const d of [...(byId.data ?? []), ...(byKey.data ?? [])] as { id: number; contact_id: number | null; phone_key: string | null; manager_id: string | null }[]) {
    const cid = d.contact_id ?? (d.phone_key ? byPhone.get(d.phone_key) : undefined)
    if (cid && contactIds.includes(cid)) deals.set(d.id, { id: d.id, contact_id: cid, manager_id: d.manager_id })
  }
  if (!deals.size) return { created: 0, dealIds: [] }

  const { data: tasks, error: tErr } = await sb.from('deal_tasks').select('deal_id, title, created_at')
    .in('deal_id', [...deals.keys()]).eq('title', CALLBACK_TITLE).gte('created_at', since)
  if (tErr) throw new Error(`deal_tasks: ${tErr.message}`)

  const plan = planCallbacks(rows, [...deals.values()], (tasks ?? []) as ExistingTask[])
  if (!plan.length) return { created: 0, dealIds: [] }
  const { data: users } = await sb.from('users').select('id, name').in('id', plan.map(p => p.assignee).filter((x): x is string => !!x))
  const names = new Map(((users ?? []) as { id: string; name: string | null }[]).map(u => [u.id, u.name]))
  const { error: insErr } = await sb.from('deal_tasks')
    .insert(plan.map(p => ({ ...p, assignee_name: p.assignee ? names.get(p.assignee) ?? null : null })))
  if (insErr) throw new Error(`deal_tasks insert: ${insErr.message}`)
  return { created: plan.length, dealIds: plan.map(p => p.deal_id) }
}
