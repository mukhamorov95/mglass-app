import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { loadSellerQueue } from './autoAssign'
import { decide } from '@/lib/leadDistribution/rules'

export async function assignSiteDeal(sb: SupabaseClient, id: number) {
  const { data: deal, error } = await sb.from('deals').select('manager_id,contact_id,phone_key')
    .eq('id', id).eq('system_of_record', 'app').is('archived_at', null).is('lost_at', null).is('won_at', null).maybeSingle()
  if (error) throw error
  if (!deal) return
  let manager = deal.manager_id
  if (!manager) {
    let contact = deal.contact_id
    if (!contact && deal.phone_key) {
      const match = await sb.from('contact_channels').select('contact_id').eq('kind','phone').eq('value',deal.phone_key).maybeSingle()
      if (match.error) throw match.error
      contact = match.data?.contact_id
    }
    if (contact) {
      const owner = await sb.from('contacts').select('owner_user_id').eq('id',contact).single()
      if (owner.error) throw owner.error
      if (owner.data?.owner_user_id) {
        const user = await sb.from('users').select('id').eq('id',owner.data.owner_user_id).eq('active',true).maybeSingle()
        if (user.error) throw user.error
        manager = user.data?.id
      }
    }
    if (!manager) {
      const queue = await loadSellerQueue(sb, Date.now())
      const states = queue.states()
      const recent = await sb.from('deals').select('manager_id,created_at,contact_id').eq('source','site').eq('system_of_record','app').gte('created_at',queue.dayStart)
      if (recent.error) throw recent.error
      for (const seller of queue.sellers) {
        const state = states.find(s => s.id === seller.id)!
        // A matched contact may already count in the inbox rotation.
        const extra = (recent.data ?? []).filter(d => !d.contact_id && d.manager_id === seller.uuid)
        state.todayCount += extra.length
        for (const row of extra) state.lastAssignedAt = Math.max(state.lastAssignedAt ?? 0, Date.parse(row.created_at)/1000)
      }
      const choice = decide({known:null,sellers:states})
      if (choice.status !== 'decided') return
      manager = queue.sellers.find(s => s.id === choice.userId)!.uuid
    }
    const write = await sb.from('deals').update({manager_id:manager,...(!deal.contact_id && contact ? {contact_id:contact} : {})})
      .eq('id',id).is('manager_id',null).select('id').maybeSingle()
    if (write.error) throw write.error
    if (!write.data) return
  }
  const who = await sb.from('users').select('name').eq('id',manager).single()
  if (who.error) throw who.error
  const tasks = await sb.from('deal_tasks').update({assignee:manager,assignee_name:who.data.name})
    .eq('deal_id',id).eq('kind','call').in('title',['Перезвонить: клиент оставил номер на сайте','Связаться по заявке с сайта'])
    .is('assignee',null).is('done_at',null)
  if (tasks.error) throw tasks.error
}

export async function retrySiteOwners(sb: SupabaseClient) {
  const pending = await sb.from('deal_tasks').select('deal_id,deals!inner(system_of_record,lost_at,won_at,archived_at)')
    .eq('deals.system_of_record','app').is('deals.lost_at',null).is('deals.won_at',null).is('deals.archived_at',null)
    .in('title',['Перезвонить: клиент оставил номер на сайте','Связаться по заявке с сайта'])
    .eq('kind','call').is('done_at',null).is('assignee',null).order('due_at').limit(40)
  if (pending.error) throw pending.error
  for (const id of new Set((pending.data ?? []).map(t => Number(t.deal_id)))) await assignSiteDeal(sb,id)
}
