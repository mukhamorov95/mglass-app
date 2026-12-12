import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { avitoGetSelfId, avitoListMessages, avitoSendMessage } from '@/lib/avito'
import { glasmenToken, glasmenUserId } from './glasmen'
import { chatMessages, parseMessages } from './glasmenMessenger'
import { candidate, greeting, normalize, priceReply, type Segment } from './salesPolicy'
import { botGate } from './botGate'
import { CRM_ZONES } from '@/lib/crmStages'

const stages = new Set(CRM_ZONES.find(z => z.zone === 'Квалификация')?.stages ?? [])
type DB = SupabaseClient

async function retailPrice(db: DB, chat: string, text: string) {
  const { data: contact } = await db.from('contact_channels').select('contact_id').eq('kind','avito').eq('value',chat).single()
  if (!contact) return null
  const { data: q } = await db.from('ivan_qualifications')
    .select('handoff_deal_id,handoff_estimate_id,handoff_key,flags')
    .eq('contact_id',contact.contact_id).eq('handoff_pending',false).eq('needs_human',false).eq('disqualified',false).single()
  if (!q?.handoff_estimate_id || !q.handoff_key || q.flags?.refused || q.flags?.spam || q.flags?.not_our_profile) return null
  const { data: deal } = await db.from('deals').select('id').eq('id',q.handoff_deal_id).eq('contact_id',contact.contact_id)
    .eq('segment','b2c').eq('system_of_record','app').is('lost_at',null).is('won_at',null).is('archived_at',null).single()
  if (!deal) return null
  const { data: e } = await db.from('deal_estimates').select('id,price_target,request_note,questions,estimated_at')
    .eq('deal_id',deal.id).eq('request_key',q.handoff_key).eq('id',q.handoff_estimate_id).is('agent_error',null)
    .in('status',['estimated','kp_draft']).single()
  if (!e?.estimated_at || e.questions?.some((v: {answer?: string}) => !v.answer)) return null
  const {data: ready} = await db.from('avito_estimate_ready').select('estimate_id')
    .eq('estimate_id',e.id).eq('estimated_at',e.estimated_at).eq('amount',e.price_target).single()
  if (!ready) return null
  const original = String(e.request_note ?? '').replace(/^(?:Дополнение клиента: )?КЛИЕНТ: /gm,'')
  if (normalize(original) !== normalize(text)) return null
  const {data: latest} = await db.from('deal_estimates').select('id').eq('deal_id',deal.id).order('id',{ascending:false}).limit(1).single()
  return latest?.id === e.id ? priceReply('b2c',Number(e.price_target)) : null
}

async function reply(db: DB, segment: Segment, chat: string, action: 'welcome'|'price', text: string) {
  if (segment === 'b2c') {
    const { data: lead } = await db.from('crm_leads').select('manager,bot_muted,status,stage').eq('avito_chat_id',chat).single()
    if (!lead || !botGate(lead,stages).allowed) return null
    return action === 'welcome' ? greeting(segment,text) : retailPrice(db,chat,text)
  }
  const {data: i} = await db.from('b2b_inquiries').select('id,request,listing,ivan_quote_id,ivan_questions')
    .eq('avito_chat_id',chat).eq('source','avito').in('status',['new','answered']).is('b2b_order_id',null).single()
  if (!i?.listing || !/зеркал|стекл|витрин|фасад/i.test(i.listing) || /ваканси|сверловщик|резчик|работник|оператор|монтажник|водитель/i.test(i.listing)) return null
  if (action === 'welcome') return greeting(segment,text)
  if (!i.ivan_quote_id || i.ivan_questions?.length || normalize(i.request ?? '') !== normalize(text)) return null
  const {data: o} = await db.from('b2b_orders').select('total_after_discount,notes').eq('id',i.ivan_quote_id).single()
  if (!o) return null
  const meta = JSON.parse(o.notes || '{}')
  return meta.status === 'quote' && meta.ivan_inquiry_id === i.id ? priceReply(segment,Number(o.total_after_discount)) : null
}

async function deliver(db: DB, segment: Segment, chat: string, own: number, since: number) {
  const {data: ledger,error} = await db.from('avito_sales_dispatch').select('action,body,state').eq('segment',segment).eq('chat_id',chat)
  if (error) throw error
  if (ledger.some(d => d.action === 'price' || d.state !== 'sent')) return false
  const history = async () => {
    if (segment === 'b2c') return parseMessages(await avitoListMessages(own,chat),chat)
    const result = await chatMessages(chat,100)
    if (!result.ok) throw Error('history')
    return result.value
  }
  const plan = candidate(await history(), own, since, ledger, Date.now())
  if (!plan) return false
  const {action,text} = plan
  const body = await reply(db,segment,chat,action,text)
  if (!body) return false
  const again = candidate(await history(), own, since, ledger, Date.now())
  if (!again || again.text !== text || again.action !== action) return false
  const {data: enabled} = await db.from('avito_sales_control').select('enabled_since').eq('segment',segment).eq('account_id',own).single()
  if (!enabled || Date.parse(enabled.enabled_since) !== since || await reply(db,segment,chat,action,text) !== body) return false
  const key = {segment,chat_id:chat,action}
  const claim = await db.from('avito_sales_dispatch').insert({...key,body})
  if (claim.error?.code === '23505') return false
  if (claim.error) throw claim.error
  try {
    if (segment === 'b2c') await avitoSendMessage(own,chat,body)
    else {
      const r = await fetch('https://api.avito.ru/messenger/v1/accounts/'+own+'/chats/'+encodeURIComponent(chat)+'/messages',{
        method:'POST', headers:{ Authorization:'Bearer '+await glasmenToken(),'Content-Type':'application/json' },
        body: JSON.stringify({message:{text:body},type:'text'}), signal:AbortSignal.timeout(12000),
      })
      if (!r.ok) throw Error('send')
    }
  } catch {
    await db.from('avito_sales_dispatch').update({state:'review'}).match(key)
    throw Error('verify delivery')
  }
  const saved = await db.from('avito_sales_dispatch').update({state:'sent'}).match(key)
  if (saved.error) throw saved.error
  return true
}

export async function runSales(db: DB) {
  const {data,error} = await db.from('avito_sales_control').select('*').not('enabled_since','is',null)
  if (error) throw error
  const errors: string[] = []
  let sent = 0
  const { data: oldBot } = await db.from('ai_settings').select('value').eq('key','bot_enabled').single()
  for (const row of data) {
    const segment: Segment = row.segment
    try {
      if (segment === 'b2c' && oldBot?.value !== 'false') continue
      const since = Math.max(Date.parse(row.enabled_since),Date.now()-86400000)
      const retail = segment === 'b2c'
      const records = retail
        ? db.from('crm_leads').select('avito_chat_id').eq('source','avito').eq('avito_user_id',row.account_id).eq('bot_muted',false)
        : db.from('b2b_inquiries').select('avito_chat_id').eq('source','avito').in('status',['new','answered'])
      const chats = await records.gte('created_at',new Date(since).toISOString()).not('avito_chat_id','is',null).order('created_at',{ascending:false}).limit(100)
      if (chats.error) throw chats.error
      if (!chats.data.length) continue
      const own = retail ? await avitoGetSelfId() : glasmenUserId()
      if (!own || own !== Number(row.account_id)) throw Error('account')
      for (const c of chats.data) {
        try { if (await deliver(db,segment,c.avito_chat_id,own,Date.parse(row.enabled_since))) sent++ }
        catch { errors.push(segment+' delivery') }
      }
    } catch { errors.push(segment+' setup') }
  }
  return {sent,errors}
}
