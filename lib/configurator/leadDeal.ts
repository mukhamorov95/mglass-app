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

type Lead = { name: string; phone: string; source: string; comment?: string }

export async function dealForLead(svc: SupabaseClient, lead: Lead): Promise<{ dealId: number; created: boolean } | null> {
  const label = sourceLabel(lead.source)
  const note = [`Заявка: ${label}`, lead.comment].filter(Boolean).join('\n')
  const pk = phoneKey(lead.phone)
  if (pk) {
    const { data } = await svc.from('deals').select('id')
      .eq('phone_key', pk).eq('system_of_record', 'app').is('archived_at', null).is('lost_at', null).is('won_at', null)
      .order('updated_at', { ascending: false }).limit(1)
    const id = Number((data ?? [])[0]?.id)
    if (Number.isFinite(id) && id > 0) {
      const { error } = await svc.from('deal_notes').insert({ deal_id: id, text: `Повторная заявка\n${note}`, author_name: label })
      if (error) console.error('[configurator/lead] repeat note:', error.message)
      if (isCallbackLead(lead.source)) {
        const title = 'Перезвонить: клиент оставил номер на сайте'
        const open = await svc.from('deal_tasks').select('id').eq('deal_id',id).eq('title',title).is('done_at',null).limit(1).maybeSingle()
        if (open.error) throw open.error
        if (!open.data) {
          const task = await svc.from('deal_tasks').insert({deal_id:id,title,kind:'call',due_at:new Date().toISOString(),created_by_name:label})
          if (task.error) throw task.error
          await syncNextContact(svc,id)
        }
      }
      return { dealId: id, created: false }
    }
  }

  let contactId: number | null = null
  if (pk) {
    const { data: ch } = await svc.from('contact_channels').select('contact_id').in('kind', ['phone', 'whatsapp']).eq('value', pk).limit(1).maybeSingle()
    contactId = (ch as { contact_id: number } | null)?.contact_id ?? null
  }

  const now = new Date().toISOString()
  const { data, error } = await svc.from('deals').insert({
    client_name: lead.name.trim(),
    phone: lead.phone,
    phone_key: pk,
    title: isCallbackLead(lead.source) ? 'Просят перезвонить — заявка с сайта' : lead.source === 'site-pro' ? 'Заявка с mglass.pro' : 'Заявка с сайта',
    tags: ['Сайт'],
    source: 'site',
    system_of_record: 'app',
    segment: 'b2c',
    contact_id: contactId,
    stage: FIRST_STAGE,
    stage_changed_at: now,
    created_by_name: label,
  }).select('id').single()
  if (error || !data) {
    console.error('[configurator/lead] deal insert:', error?.message)
    return null
  }
  const id = Number(data.id)
  // Правило 10.1: у новой сделки сразу есть следующий шаг — связаться сейчас.
  const writes = await Promise.all([
    svc.from('deal_notes').insert({ deal_id: id, text: note, author_name: label }),
    svc.from('deal_tasks').insert({ deal_id: id, title: isCallbackLead(lead.source) ? 'Перезвонить: клиент оставил номер на сайте' : 'Связаться по заявке с сайта', kind: 'call', due_at: now, created_by_name: label }),
  ])
  for (const w of writes) if (w.error) console.error('[configurator/lead] deal extras:', w.error.message)
  await syncNextContact(svc, id)
  return { dealId: id, created: true }
}

export async function linkSiteLead(svc: SupabaseClient, leadId: number, lead: Lead) {
  const deal = await dealForLead(svc, lead)
  if (!deal) throw new Error('deal_not_created')
  const { error } = await svc.from('site_leads').update({ deal_id: deal.dealId }).eq('id', leadId).select('id').single()
  if (error) throw new Error('lead_not_linked')
  try { await assignSiteDeal(svc, deal.dealId) }
  catch { console.error('[configurator/lead] assignment pending', { dealId: deal.dealId }) }
  return deal
}
