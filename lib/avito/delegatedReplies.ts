import type {SupabaseClient} from '@supabase/supabase-js'
import {glasmenUserId,glasmenToken} from './glasmen'
import {chatMessages,type ChatMessage} from './glasmenMessenger'

type Reply = {inquiry_id:number;chat_id:string;inbound_id:string;body:string;created_at:string}

export function stillCurrent(messages: ChatMessage[], row:Reply, own:number, now:number) {
  const end = messages.filter(m=>!m.isSystem).at(-1)
  if (!end || end.chatId!==row.chat_id || end.msgId!==row.inbound_id || end.authorId===own || !end.authorId) return false
  if (messages.some(m=>!m.isSystem && m.at===end.at && m.authorId===own)) return false
  const age = now-Date.parse(row.created_at)
  return age>=0 && age<15*60000 && Date.parse(end.at)<=now && now-Date.parse(end.at)<86400000
}

async function current(chat:string) {
  const r=await chatMessages(chat,100)
  if (!r.ok) throw Error('history unavailable')
  return r.value
}

async function deliver(db:SupabaseClient,row:Reply,own:number) {
  const key={chat_id:row.chat_id,inbound_id:row.inbound_id}
  const inquiry=await db.from('b2b_inquiries').select('id').match({id:row.inquiry_id,avito_chat_id:row.chat_id,source:'avito'})
    .in('status',['new','answered','quoted']).maybeSingle()
  const incoming=await db.from('glasmen_chat_messages').select('msg_id').match({chat_id:row.chat_id,msg_id:row.inbound_id,direction:'in'}).maybeSingle()
  if(inquiry.error || incoming.error) throw Error('lookup')
  const claim=await db.from('ivan_chat_replies').update({state:'sending'}).match({...key,state:'queued',body:row.body,inquiry_id:row.inquiry_id}).select('inbound_id').maybeSingle()
  if(claim.error) throw claim.error
  if(!claim.data) return
  async function finish(state:string,sent_id:string|null=null) {
    const saved=await db.from('ivan_chat_replies').update({state,sent_id,checked_at:new Date().toISOString()}).match({...key,state:'sending'})
    if(saved.error) throw saved.error
  }
  try {
    if(!inquiry.data || !incoming.data || !stillCurrent(await current(row.chat_id),row,own,Date.now())) {
      await finish('stale')
      return
    }
    const r=await fetch('https://api.avito.ru/messenger/v1/accounts/'+own+'/chats/'+encodeURIComponent(row.chat_id)+'/messages',{
      method:'POST',headers:{Authorization:'Bearer '+await glasmenToken(),'Content-Type':'application/json'},
      body:JSON.stringify({message:{text:row.body},type:'text'}),signal:AbortSignal.timeout(12000),
    })
    if(!r.ok) throw Error('send')
    const result=await r.json().catch(()=>null)
    for(const delay of [0,1500,3500]) {
      if(delay) await new Promise(resolve=>setTimeout(resolve,delay))
      const history=await current(row.chat_id)
      const idx=history.findIndex(m=>m.msgId===row.inbound_id)
      const sent=idx<0?undefined:history.slice(idx+1).find(m=>m.authorId===own && m.text===row.body && (!result?.id || m.msgId===result.id))
      if(!sent) continue
      const log=await db.from('glasmen_chat_messages').upsert({msg_id:sent.msgId,chat_id:row.chat_id,direction:'out',body:row.body,sent_at:sent.at},{onConflict:'msg_id',ignoreDuplicates:true})
      if(log.error) throw log.error
      await finish('sent',sent.msgId)
      return
    }
    throw Error('unconfirmed')
  }catch{
    await finish('review')
    throw Error('review')
  }
}

export async function delegatedReplies(db:SupabaseClient) {
  const queued=await db.from('ivan_chat_replies').select('inquiry_id,chat_id,inbound_id,body,created_at').eq('state','queued').order('created_at').limit(5)
  if(queued.error) throw queued.error
  if(!queued.data.length) return 0
  const own=glasmenUserId()
  if(!own) throw Error('account')
  const control=await db.from('avito_sales_control').select('enabled_since').match({segment:'b2b',account_id:own}).single()
  if(!control.data?.enabled_since) return 0
  const results=await Promise.allSettled(queued.data.map(row=>deliver(db,row,own)))
  return results.filter(r=>r.status==='rejected').length
}
