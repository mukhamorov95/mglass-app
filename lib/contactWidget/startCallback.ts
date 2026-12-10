import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isOnlinePbxConfigured, onlinePbxCall, onlinePbxDefaultExt } from '@/lib/onlinepbx'
import { callbackWindow, type CallbackHours } from '@/lib/contactWidget/callbackHours'

// «Перезвоните мне» с сайта (В2): в рабочие часы АТС сразу звонит тому, кто в настройке
// site_callback_settings.call_first, и после ответа набирает клиента. Вне часов — говорим
// клиенту, когда перезвоним. Звонок не удался — сделка с задачей «Перезвонить» уже есть,
// заявка не теряется. Ответ — только статус для окна виджета, без номеров.

export type CallbackStatus =
  | { status: 'off' }
  | { status: 'calling' }
  | { status: 'failed' }
  | { status: 'closed'; label: string | null }

type Settings = { enabled: boolean; call_first: string | null; hours: CallbackHours }

export async function startCallback(svc: SupabaseClient, phone: string, dealId: number | null, now = new Date()): Promise<CallbackStatus> {
  const { data, error } = await svc.from('site_callback_settings').select('enabled, call_first, hours').eq('id', 1).maybeSingle()
  if (error) { console.error('[callback] settings:', error.message); return { status: 'off' } }
  const s = data as Settings | null
  if (!s?.enabled || !s.call_first?.trim() || !isOnlinePbxConfigured()) return { status: 'off' }

  const win = callbackWindow(now, s.hours ?? {})
  let result: CallbackStatus
  let note: string
  if (!win.open) {
    result = { status: 'closed', label: win.label }
    note = `Звонок с сайта вне рабочего времени — клиенту сказали: перезвоним ${win.label ?? 'в рабочее время'}`
  } else {
    try {
      let ext = ''
      if (dealId) {
        const { data: deal, error } = await svc.from('deals').select('manager_id').eq('id', dealId).maybeSingle()
        if (error) throw new Error('Не удалось прочитать ответственного')
        if (deal?.manager_id) {
          const user = await svc.from('users').select('pbx_ext').eq('id', deal.manager_id).eq('active', true).maybeSingle()
          if (user.error) throw new Error('Не удалось прочитать добавочный менеджера')
          ext = user.data?.pbx_ext?.trim() || ''
        }
      }
      const configured = s.call_first.trim()
      ext ||= /^52\d{2}$/.test(configured) ? onlinePbxDefaultExt()?.trim() || '' : configured
      if (!ext || /^52\d{2}$/.test(ext)) throw new Error('Не задан добавочный абонента для обратного звонка')
      const r = await onlinePbxCall(phone, ext)
      if (!r.ok) console.warn('[widget/callback] PBX rejected call', { dealId, code: String(r.body.errorCode ?? 'unknown').slice(0, 40) })
      result = { status: r.ok ? 'calling' : 'failed' }
      note = r.ok ? 'АТС соединяет: звонок менеджеру, затем клиенту' : `АТС не приняла звонок: ${String(r.body?.comment ?? 'без пояснения').slice(0, 200)}`
    } catch (e) {
      console.warn('[widget/callback] call failed', { dealId, error: e instanceof Error ? e.name : 'unknown' })
      result = { status: 'failed' }
      note = `АТС не ответила: ${(e as Error).message.slice(0, 200)}`
    }
  }
  if (dealId) {
    const { error: noteErr } = await svc.from('deal_notes').insert({ deal_id: dealId, text: note, author_name: 'Виджет связи' })
    if (noteErr) console.error('[callback] note:', noteErr.message)
  }
  return result
}
