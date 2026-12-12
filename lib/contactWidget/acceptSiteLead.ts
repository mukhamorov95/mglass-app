import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { phoneKey } from '@/lib/b2c/phoneKey'
import { isCallbackLead, linkSiteLead, type SiteCrmLink } from '@/lib/configurator/leadDeal'
import type { LeadConfig, SiteLeadRow } from '@/lib/configurator/leadPayload'
import { readCallbackPlan, startCallback, type CallbackStatus } from './startCallback'

const REQUEST_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export function callbackRequestId(raw: unknown) {
  return typeof raw === 'string' && REQUEST_UUID.test(raw) ? raw.toLowerCase() : null
}

type Result =
  | { kind: 'storage_failed' }
  | { kind: 'key_conflict' }
  | { kind: 'accepted'; id: number; deal: SiteCrmLink | null; callback: CallbackStatus | null; repeated: boolean }

export async function acceptSiteLead(
  svc: SupabaseClient, row: SiteLeadRow, config: LeadConfig | null, ip: string, rawKey: unknown, now = new Date(),
): Promise<Result> {
  const widget = isCallbackLead(row.source)
  const key = widget ? callbackRequestId(rawKey) : null
  // A settings outage never prevents storing/retrying the inquiry. It does suppress dialing.
  const plan = widget ? await readCallbackPlan(svc, now).catch(() => null) : null
  const due = plan?.window.open === false ? plan.window.opensAt ?? now : now
  const saved = await svc.from('site_leads').insert({
    ...row, ip, config, crm_status: 'pending', crm_due_at: due.toISOString(), crm_retry_at: now.toISOString(),
    ...(key ? { callback_request_id: key } : {}),
  }).select('id').single()

  if (saved.error?.code === '23505' && key) {
    const prior = await svc.from('site_leads').select('id,phone,source,deal_id,crm_status,callback_claimed_at,callback_result')
      .eq('callback_request_id', key).maybeSingle()
    if (prior.error || !prior.data) return { kind: 'storage_failed' }
    if (prior.data.source !== row.source || phoneKey(prior.data.phone) !== phoneKey(row.phone)) return { kind: 'key_conflict' }
    // Never use a replay to initiate a call, even if the first request aborted before
    // the claim. The durable record is enough for CRM repair and a manual callback.
    return {
      kind: 'accepted', id: Number(prior.data.id), repeated: true,
      deal: prior.data.deal_id ? { dealId: Number(prior.data.deal_id), created: false, ready: prior.data.crm_status === 'ready' } : null,
      callback: prior.data.callback_claimed_at && (prior.data.callback_result == null || ['calling', 'pending'].includes(prior.data.callback_result))
        ? { status: 'pending' } : null,
    }
  }
  if (saved.error || !saved.data) return { kind: 'storage_failed' }

  const id = Number(saved.data.id)
  let deal: SiteCrmLink | null = null
  let callback: CallbackStatus | null = null
  try { deal = await linkSiteLead(svc, id, row) }
  catch { console.warn('[site lead] CRM link pending', { leadId: id }) }

  if (plan && !plan.window.open) {
    // No PBX I/O; match the deadline already persisted with this intake.
    callback = { status: 'closed', label: plan.window.label }
    if (deal) {
      try { await startCallback(svc, row.phone, deal.dealId, now, id, plan) }
      catch { /* No outbound action; keep the promise backed by crm_due_at. */ }
    }
  } else if (plan?.first && key && deal?.ready) {
    try {
      const claim = await svc.rpc('claim_site_callback', { p_id: id })
      if (claim.error) throw claim.error
      if (typeof claim.data === 'string' && claim.data) {
        callback = await startCallback(svc, row.phone, deal.dealId, now, id, plan, claim.data)
        const result = await svc.from('site_leads').update({ callback_result: callback.status }).eq('id', id)
        if (result.error) console.warn('[site lead] callback result not saved', { leadId: id })
      }
    } catch {
      // The CRM task remains actionable. Do not retry an uncertain call claim.
      console.warn('[site lead] callback not confirmed; kept manual task', { leadId: id })
    }
  }
  return { kind: 'accepted', id, deal, callback, repeated: false }
}
