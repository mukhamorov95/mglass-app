import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { assignSiteDeal } from '@/lib/crm/siteDealOwner'
import { FIRST_STAGE } from '@/lib/crmStages'
import { phoneKey } from '@/lib/b2c/phoneKey'
import { syncNextContact } from '@/lib/crm/dealTasksSync'

// Заявка с сайта → сделка в CRM приложения (system_of_record = 'app' — иначе воронка её не видит).
// AmoCRM не трогаем. 3D-конструктор — Ш3, решение 11 от 02.10; квиз mglass.pro и остальные формы —
// решение владельца 09.12 («заявки квиза — к нам в CRM»). Телефон уже есть в живой сделке
// приложения — вторую не заводим: повторное обращение ложится в последнюю сделку заметкой.
const LABELS: Record<string, string> = {
  envybox: 'Сайт · Envybox',
  'configurator-3d': 'Сайт · 3D-конструктор',
  'site-pro': 'Сайт mglass.pro · квиз',
  'widget-zerkala': 'Сайт зеркал · «Перезвоните мне»',
  'widget-pro': 'Сайт mglass.pro · «Перезвоните мне»',
  'widget-peregorodki': 'Сайт перегородок · «Перезвоните мне»',
}
export const isCallbackLead = (source: string) => source.startsWith('widget-')
export const sourceLabel = (source: string) => LABELS[source] ?? `Сайт · ${source}`

type Lead = { phone: string; source: string }
export type SiteCrmLink = { dealId: number; created: boolean; ready: boolean }
const RETRY_DELAY = 5 * 60_000
const RETRY_BATCH = 15

export async function linkSiteLead(svc: SupabaseClient, leadId: number, lead: Lead): Promise<SiteCrmLink> {
  const callback = isCallbackLead(lead.source)
  const { data, error } = await svc.rpc('prepare_site_lead_crm', {
    p_id: leadId,
    p_phone_key: phoneKey(lead.phone),
    p_stage: FIRST_STAGE,
    p_label: sourceLabel(lead.source),
    p_title: callback ? 'Просят перезвонить — заявка с сайта' : lead.source === 'site-pro' ? 'Заявка с mglass.pro' : 'Заявка с сайта',
    p_task_title: callback ? 'Перезвонить: клиент оставил номер на сайте' : 'Связаться по заявке с сайта',
  }).single()
  if (error || !data) throw new Error('site_lead_link_pending', { cause: error })
  const row = data as { deal_id: number; created: boolean; ready: boolean }
  const link = { dealId: Number(row.deal_id), created: row.created, ready: row.ready }
  if (link.ready) return link
  try {
    await assignSiteDeal(svc, link.dealId)
    await syncNextContact(svc, link.dealId)
    const result = await svc.rpc('finish_site_lead_crm', { p_id: leadId })
    if (result.error) throw result.error
    return { ...link, ready: result.data === true }
  } catch {
    // The atomic link survives. Retry CRM delivery without calling the client.
    console.warn('[site lead] assignment pending', { leadId, dealId: link.dealId })
    return link
  }
}

/** Only explicitly queued site submissions. A CRM retry never dispatches telephony. */
export async function retrySiteLeads(svc: SupabaseClient, now = Date.now()) {
  const { data, error } = await svc.from('site_leads').select('id,phone,source')
    .eq('crm_status', 'pending').lte('crm_retry_at', new Date(now).toISOString())
    .order('crm_retry_at').order('id').limit(RETRY_BATCH)
  if (error) throw error
  const report = { checked: 0, ready: 0, pending: 0, errors: 0 }
  for (const lead of data ?? []) {
    const id = Number(lead.id)
    // Bounded recovery lease: a stuck request won't block the queue; RPCs
    // are idempotent and repeat writes cannot recreate a deal/task.
    const lease = await svc.from('site_leads')
      .update({ crm_retry_at: new Date(now + RETRY_DELAY).toISOString() })
      .eq('id', id).eq('crm_status', 'pending').lte('crm_retry_at', new Date(now).toISOString())
      .select('id').maybeSingle()
    if (lease.error) { report.errors++; continue }
    if (!lease.data) continue
    report.checked++
    try {
      if ((await linkSiteLead(svc, id, lead)).ready) report.ready++
      else report.pending++
    } catch {
      report.errors++
      console.warn('[site lead] CRM retry pending', { leadId: id })
    }
  }
  return report
}
