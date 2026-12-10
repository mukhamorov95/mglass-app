import type { SupabaseClient } from '@supabase/supabase-js'
import { phoneKey } from '@/lib/b2c/phoneKey'

type Event = { type?: string; number?: string; answered_stamp?: number }
type Call = { uuid:string; talk_sec:number; hangup_cause:string|null; raw:{events?:Event[]; end_stamp?:number} }

export function callbackOutcome(call: Call, ext: string, phone: string) {
  if (!call.raw?.end_stamp) return null
  if (call.talk_sec > 0) return 'Разговор состоялся'
  const events = call.raw.events ?? []
  const manager = events.find(e => e.type === 'user' && String(e.number) === ext)
  const transferred = events.some(e => e.type === 'transfer' && phoneKey(e.number) === phone)
  if (Number(manager?.answered_stamp) > 0 && transferred && ['NORMAL_CLEARING','NO_ANSWER','NO_USER_RESPONSE'].includes(call.hangup_cause ?? '')) return 'Клиент не ответил'
  if (manager && !Number(manager.answered_stamp) && !transferred && ['NO_ANSWER','NO_USER_RESPONSE'].includes(call.hangup_cause ?? '')) return 'Менеджер не ответил'
  return 'Соединение не подтверждено журналом АТС'
}

export async function reconcileCallbacks(sb: SupabaseClient) {
  const {data:notes,error} = await sb.from('deal_notes').select('id,deal_id,text').eq('author_name','Виджет связи')
    .or('text.like.Запрос отправлен* · заявка №*,text.like.АТС соединяет* · заявка №*').order('id',{ascending:false}).limit(150)
  if (error) throw error
  for (const n of notes ?? []) {
    const m = / · заявка №(\d+) · доб\. (\d+)(?: · ID ([\w-]+))?$/.exec(n.text)
    if (!m) continue
    const lead = await sb.from('site_leads').select('phone,created_at').eq('id',Number(m[1])).eq('deal_id',n.deal_id).maybeSingle()
    if (lead.error) throw lead.error
    const phone = phoneKey(lead.data?.phone)
    if (!phone || !lead.data) continue
    const start = Date.parse(lead.data.created_at)
    let query = sb.from('pbx_calls').select('uuid,talk_sec,hangup_cause,raw').eq('client_phone',phone).eq('direction','out').eq('ext',m[2])
    if (m[3]) query = query.eq('uuid',m[3])
    else {
      query = query.gte('started_at',new Date(start-1000).toISOString()).lt('started_at',new Date(start+60000).toISOString())
      const nearby = await sb.from('site_leads').select('id,phone').like('source','widget-%')
        .gte('created_at',new Date(start-61000).toISOString()).lt('created_at',new Date(start+61000).toISOString())
      if (nearby.error) throw nearby.error
      if (nearby.data?.filter(l=>phoneKey(l.phone)===phone).length !== 1) continue
    }
    const calls = await query.limit(2)
    if (calls.error) throw calls.error
    if (calls.data?.length !== 1) continue
    const outcome = callbackOutcome(calls.data[0],m[2],phone)
    if (!outcome) continue
    const write = await sb.from('deal_notes').update({text:`${outcome} · заявка №${m[1]} · доб. ${m[2]} · журнал АТС`}).eq('id',n.id).eq('text',n.text)
    if (write.error) throw write.error
  }
}

// Контроль первых пяти настоящих обращений после контрольного звонка владельца (site_leads №7).
export async function firstFiveCallbacks(sb: SupabaseClient) {
  const leads = await sb.from('site_leads').select('id,deal_id').gt('id',7).like('source','widget-%')
    .not('name','ilike','%тест%').order('id').limit(5)
  if (leads.error) throw leads.error
  const report = []
  for (const l of leads.data ?? []) {
    if (!l.deal_id) { report.push({lead:l.id,problem:'Нет сделки'}); continue }
    const [deal,tasks,notes] = await Promise.all([
      sb.from('deals').select('manager_id').eq('id',l.deal_id).single(),
      sb.from('deal_tasks').select('assignee').eq('deal_id',l.deal_id).eq('kind','call').eq('title','Перезвонить: клиент оставил номер на сайте'),
      sb.from('deal_notes').select('text').eq('deal_id',l.deal_id).eq('author_name','Виджет связи').like('text',`% · заявка №${l.id} ·%`).order('id',{ascending:false}).limit(1),
    ])
    if (deal.error || tasks.error || notes.error) throw deal.error || tasks.error || notes.error
    const owner=deal.data?.manager_id
    report.push({lead:l.id,deal:l.deal_id,manager:owner,callbackAssigned:!!owner && tasks.data?.some(t=>t.assignee===owner),outcome:notes.data?.[0]?.text ?? 'Нет подтверждённого результата'})
  }
  return report
}
