import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isOnlinePbxConfigured, onlinePbxCall, onlinePbxDefaultExt } from '@/lib/onlinepbx'
import { callbackWindow, type CallbackHours, type CallbackWindow } from '@/lib/contactWidget/callbackHours'

// «Перезвоните мне» с сайта (В2): в рабочие часы АТС сразу звонит тому, кто в настройке
// site_callback_settings.call_first, и после ответа набирает клиента. Вне часов — говорим
// клиенту, когда перезвоним. Звонок не удался — сделка с задачей «Перезвонить» уже есть,
// заявка не теряется. Ответ — только статус для окна виджета, без номеров.

export type CallbackStatus =
  | { status: 'off' }
  | { status: 'calling' }
  | { status: 'failed' }
  | { status: 'pending' }
  | { status: 'closed'; label: string | null }

type Settings = { enabled: boolean; call_first: string | null; hours: CallbackHours }

export type CallbackPlan = { window: CallbackWindow; first: string }

export async function readCallbackPlan(svc: SupabaseClient, now: Date): Promise<CallbackPlan | null> {
  const { data, error } = await svc.from('site_callback_settings').select('enabled, call_first, hours').eq('id', 1).maybeSingle()
  if (error) { console.error('[callback] settings:', error.message); return null }
  const s = data as Settings | null
  if (!s?.enabled) return null
  return { window: callbackWindow(now, s.hours ?? {}), first: s.call_first?.trim() ?? '' }
}

export async function startCallback(svc: SupabaseClient, phone: string, dealId: number | null, now = new Date(), leadId?: number, planned?: CallbackPlan, claimedExtension?: string): Promise<CallbackStatus> {
  const plan = planned ?? await readCallbackPlan(svc, now)
  if (!plan) return { status: 'off' }
  const win = plan.window
  if (win.open && (!plan.first || !isOnlinePbxConfigured())) return { status: 'off' }
  let result: CallbackStatus
  let note: string
  if (!win.open) {
    result = { status: 'closed', label: win.label }
    note = `Звонок с сайта вне рабочего времени — клиенту сказали: перезвоним ${win.label ?? 'в рабочее время'}`
  } else {
    let ext = claimedExtension ?? ''
    try {
      if (claimedExtension === undefined && dealId) {
        const { data: deal, error } = await svc.from('deals').select('manager_id').eq('id', dealId).maybeSingle()
        if (error) throw new Error('Не удалось прочитать ответственного')
        if (deal?.manager_id) {
          const user = await svc.from('users').select('pbx_ext').eq('id', deal.manager_id).eq('active', true).maybeSingle()
          if (user.error) throw new Error('Не удалось прочитать добавочный менеджера')
          ext = user.data?.pbx_ext?.trim() || ''
        }
      }
      const configured = plan.first
      if (claimedExtension === undefined) ext ||= /^52\d{2}$/.test(configured) ? onlinePbxDefaultExt()?.trim() || '' : configured
      if (!ext || /^52\d{2}$/.test(ext)) throw new Error('Не задан добавочный абонента для обратного звонка')
      const r = await onlinePbxCall(phone, ext)
      if (!r.ok) console.warn('[widget/callback] PBX rejected call', { dealId, code: String(r.body.errorCode ?? 'unknown').slice(0, 40) })
      result = { status: r.ok ? 'calling' : 'failed' }
      note = r.ok ? 'АТС соединяет: звонок менеджеру, затем клиенту' : `АТС не приняла звонок: ${String(r.body?.comment ?? 'без пояснения').slice(0, 200)}`
      if (r.ok && leadId) {
        const uuid = (r.body.data as {uuid?: string} | undefined)?.uuid
        note += ` · заявка №${leadId} · доб. ${ext}${uuid && /^[a-z0-9-]{1,100}$/i.test(uuid) ? ' · ID ' + uuid : ''}`
      }
    } catch (e) {
      console.warn('[widget/callback] call failed', { dealId, error: e instanceof Error ? e.name : 'unknown' })
      const pending = e instanceof Error && e.name === 'PbxDeliveryUnknown'
      result = { status: pending ? 'pending' : 'failed' }
      note = pending ? `Запрос отправлен, проверяем статус звонка${leadId ? ' · заявка №' + leadId + ' · доб. ' + ext : ''}` : `АТС не ответила: ${(e as Error).message.slice(0, 200)}`
    }
  }
  if (leadId && !note.includes(` · заявка №${leadId} ·`)) note += ` · заявка №${leadId} · виджет`
  if (dealId) {
    const { error: noteErr } = await svc.from('deal_notes').insert({ deal_id: dealId, text: note, author_name: 'Виджет связи' })
    if (noteErr) console.error('[callback] note:', noteErr.message)
  }
  return result
}
