import type { SupabaseClient } from '@supabase/supabase-js'
import { calcTotals, type B2BOrderItem } from '@/lib/b2bCalculator'
import { quoteInquiry } from '@/lib/b2b/quoteInquiry'
import { requestSmeta } from '@/lib/deals/smetaServer'
import type { LeadFlags } from '@/lib/avito/flags'
import { qualificationFlags, type QualEvent } from './ivanQualify'

const inquiryCols = 'id,request,b2b_client_id,ivan_revision,ivan_quote_id,ivan_questions'
export async function estimateInquiry(db: SupabaseClient, id: number, selections: Record<number, number> = {}, expectedRevision?: string) {
  const { data: i, error } = await db.from('b2b_inquiries').select(inquiryCols).eq('id', id).single()
  if (error) throw new Error(error.message)
  if (!i.ivan_revision || i.ivan_quote_id || (expectedRevision && expectedRevision !== i.ivan_revision)) return
  const items: B2BOrderItem[] = []
  const { result, discountPercent } = await quoteInquiry(db, i, selections, item => items.push(item))
  let questions: string[] = []
  let order = null
  if (result.kind === 'quote') {
    const t = calcTotals(items, discountPercent)
    if (!items.length || t.totalAfterDiscount !== result.total) questions = ['Проверьте итог по строкам и округление скидки.']
    else order = {
      items, discount_percent: discountPercent, total_area: t.totalAreaNet, total_weight: t.totalWeight,
      total_cost_net: t.totalCostExVat, total_cost_vat: t.totalInputVat, total_sale_inc_vat: t.totalSaleIncVat,
      total_after_discount: t.totalAfterDiscount,
      margin_percent: t.totalSaleExVatAfterDiscount ? Math.round(100 * t.profit / t.totalSaleExVatAfterDiscount) : 0,
    }
  } else questions = result.kind === 'incomplete' ? result.questions : result.reasons.map(r => r.why)
  const saved = await db.rpc('ivan_finish_b2b', { p_id: id, p_revision: i.ivan_revision, p_order: order, p_questions: questions })
  if (saved.error) throw new Error(saved.error.message)
}

// Сметчику нужна полная спецификация, включая условия в конце длинного сообщения.
export function inquiryText(events: QualEvent[]) {
  return events.filter(e => e.kind === 'message' && e.direction === 'in' && e.text?.trim())
    .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))
    .map(e => e.text!.trim()).join('\n')
}

export function ivanRoute(flags: LeadFlags, text: string) {
  const retail = /под ключ|с установкой|с монтажом|включая монтаж/i.test(text.replace(/(?:не (?:нужен |надо )?|без )под ключ/gi, ''))
  if (!flags.price_asked && !/цен[ауые]|стоимость|рассчита|посчита|сколько стоит|нуж[енаны]+.*(?:цен|смет)|запрос.*(?:цен|кп)/i.test(text)) return null
  if (retail) return 'b2c'
  if (/оптом|оптов|для производства|прямой b2b|детали по размерам/i.test(text)) return 'b2b'
  if (flags.b2b) return /стекл|раскро|детал|закал|резк/i.test(text) ? 'b2b' : null
  return /частн(?:ый|ое)|розни|для себя|душев|в квартир|в ванн|для дома/i.test(text) ? 'b2c' : null
}

export async function routeQualification(db: SupabaseClient, contactId: number) {
  const { data: q, error } = await db.from('ivan_qualifications').select('*').eq('contact_id',contactId).eq('handoff_pending',true).maybeSingle()
  if (error) throw new Error(error.message)
  if (!q) return
  async function finish(note: string, estimate?: number) {
    const update = await db.from('ivan_qualifications').update({ handoff_pending: false, handoff_note: note,
      ...(estimate ? { handoff_estimate_id: estimate } : {}) }).eq('contact_id',contactId).eq('based_on_at',q!.based_on_at)
    if (update.error) throw new Error(update.error.message)
  }
  if (q.disqualified || q.needs_human) return finish(q.draft || 'Нужна проверка менеджера.')
  const events = await db.from('activities').select('kind,direction,text,occurred_at,deal_id').eq('contact_id',contactId)
    .eq('kind','message').eq('direction','in').lte('occurred_at',q.based_on_at)
    .gte('occurred_at',new Date(Date.parse(q.based_on_at)-7*86400000).toISOString()).order('occurred_at',{ascending:false}).limit(40)
  if (events.error) throw new Error(events.error.message)
  if (q.handoff_estimate_id) {
    const estimate = await db.from('deal_estimates').select('status,updated_at,request_note')
      .eq('id', q.handoff_estimate_id).eq('deal_id', q.handoff_deal_id).single()
    if (estimate.error) throw new Error(estimate.error.message)
    if (estimate.data.status === 'questions') {
      const afterQuestion = (events.data ?? []).filter(e =>
        Date.parse(e.occurred_at) > Date.parse(estimate.data.updated_at) && e.deal_id === q.handoff_deal_id)
      const details = inquiryText(afterQuestion)
      if (details) {
        const updated = await db.from('deal_estimates').update({
          request_note: [estimate.data.request_note, 'Дополнение клиента: ' + details].filter(Boolean).join('\n'),
          status: 'requested', agent_run_at: null, agent_error: null, updated_at: new Date().toISOString(),
        }).eq('id', q.handoff_estimate_id).eq('status', 'questions').eq('updated_at', estimate.data.updated_at)
        if (updated.error) throw new Error(updated.error.message)
        return finish('Дополнение клиента передано сметчику на проверку.')
      }
      return finish('Сметчик задал вопросы. Менеджер может внести ответ в карточке сделки.')
    }
    return finish('Сметчик ведёт заявку в карточке сделки.')
  }
  const text = inquiryText(events.data ?? [])
  const flags = qualificationFlags(q.flags ?? {}, q, text)
  if (/перегород|душев/i.test(text)) flags.product = true
  if (/\d{3,4}\s*[/х×x]\s*\d{3,4}/iu.test(text)) flags.sizes = true
  const channel = ivanRoute(flags,text)
  if (!text || !channel) return finish(flags.price_asked ? 'Что нужно рассчитать: поставку от производства или заказ MGlass для частного клиента?' : q.draft || 'Какое изделие нужно рассчитать?')
  if (channel === 'b2c') {
    if (!flags.product || !flags.sizes) return finish(!flags.product ? 'Какое изделие нужно рассчитать?' : 'Какие ширина и высота изделия?')
    if (!flags.address_known && !/самовывоз|[а-яё]+ (?:проезд|проспект|шоссе|переулок)/iu.test(text)) return finish('Предусмотрен самовывоз или доставка и монтаж? Если нужен выезд, укажите адрес.')
  }
  const target = await db.rpc('ivan_target',{p_contact:contactId,p_at:q.based_on_at,p_channel:channel,p_text:text})
  if (target.error) throw new Error(target.error.message)
  if (!target.data || target.data.inquiry) return
  if (target.data.question) return finish(target.data.question)
  const queued = await requestSmeta(db,target.data.deal,{id:null,name:'Иван'},text,target.data.key)
  await finish('Передано сметчику B2C.',Number((queued.estimate as {id:number}).id))
}

export async function runIvanEstimator(db: SupabaseClient) {
  const contacts = await db.from('ivan_qualifications').select('contact_id').eq('handoff_pending',true).order('based_on_at').limit(20)
  if (contacts.error) throw new Error(contacts.error.message)
  const errors: string[] = []
  for (const q of contacts.data) {
    try { await routeQualification(db,q.contact_id) } catch { errors.push(`contact:${q.contact_id}`) }
  }
  const inquiries = await db.from('b2b_inquiries').select('id').not('ivan_revision','is',null).is('ivan_questions',null)
    .is('ivan_quote_id',null).is('b2b_order_id',null).in('status',['new','answered']).order('updated_at').limit(20)
  if (inquiries.error) throw new Error(inquiries.error.message)
  for (const i of inquiries.data) {
    try { await estimateInquiry(db,i.id) } catch { errors.push(`inquiry:${i.id}`) }
  }
  return { contacts: contacts.data.length, inquiries: inquiries.data.length, errors }
}
