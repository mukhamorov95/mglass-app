import {it,vi,expect} from 'vitest'
import type {SupabaseClient} from '@supabase/supabase-js'
import {runSales} from '@/lib/avito/sales'
import {avitoListMessages,avitoSendMessage} from '@/lib/avito'
import {chatMessages} from '@/lib/avito/glasmenMessenger'
vi.mock('server-only',()=>({}))
vi.mock('@/lib/avito',()=>({avitoGetSelfId:async()=>11,avitoListMessages:vi.fn(),avitoSendMessage:vi.fn()}))
vi.mock('@/lib/avito/glasmen',()=>({glasmenUserId:()=>22,glasmenToken:async()=>'mock'}))
vi.mock('@/lib/avito/glasmenMessenger',async(importOriginal)=>({...await importOriginal<typeof import('@/lib/avito/glasmenMessenger')>(),chatMessages:vi.fn()}))
for(const segment of ['b2c','b2b']) it('симуляция '+segment,async()=>{
  const text='172 зеркала 800×1375 мм'
  const first=Math.floor(Date.now()/1000)-30
  const created=new Date(first*1000).toISOString()
  const retail=segment==='b2c'
  const account_id=retail?11:22
  const sent:string[]=[]
  const record=async(s:string)=>{sent.push(s)}
  const inbox=[{id:'a',author_id:99,created:first,content:{text}}]
  vi.mocked(avitoListMessages).mockResolvedValue(inbox)
  vi.mocked(avitoSendMessage).mockImplementation(async(_a,_c,t)=>record(t))
  vi.mocked(chatMessages).mockImplementation(async()=>({ok:true,value:inbox.map(m=>({authorId:m.author_id,text:m.content.text,at:created,isSystem:false,msgId:m.id,chatId:'abc'}))}))
  vi.stubGlobal('fetch',async(_url:string,r:{body:string})=>{await record(JSON.parse(r.body).message.text);return {ok:true}})
  const rows:Record<string,Record<string,unknown>[]>={
    avito_sales_control:[{segment,account_id,enabled_since:new Date(first*1000-1000).toISOString()}],
    ai_settings:[{key:'bot_enabled',value:'false'}],avito_sales_dispatch:[],
    crm_leads:[{avito_user_id:11,source:'avito',bot_muted:false,avito_chat_id:'abc'}],
    contact_channels:[{kind:'avito',value:'abc',contact_id:2}],
    ivan_qualifications:[{contact_id:2,handoff_pending:false,needs_human:false,disqualified:false,handoff_key:'key',handoff_deal_id:3,handoff_estimate_id:4}],
    deals:[{id:3,contact_id:2,segment:'b2c',system_of_record:'app'}],
    deal_estimates:[{id:4,deal_id:3,request_key:'key',estimated_at:created,price_target:290000,request_note:'КЛИЕНТ: '+text,status:'estimated'}],
    avito_estimate_ready:[{estimate_id:4,estimated_at:created,amount:290000}],
    b2b_inquiries:[{id:1,source:'avito',avito_chat_id:'abc',listing:'Зеркала на заказ',status:'new',ivan_quote_id:7,request:text}],
    b2b_orders:[{id:7,total_after_discount:290000,notes:JSON.stringify({status:'quote',ivan_inquiry_id:1})}],
  }
  const db={from(t:string){
    let data=rows[t]
    return {select(){return this},eq(k:string,v:unknown){data=data.filter(x=>x[k]===v);return this},is(){return this},not(){return this},order(){return this},limit(){return this},gte(){return this},
      in(k:string,v:unknown[]){data=data.filter(x=>v.includes(x[k]));return this},single(){return {data:data[0]}},get data(){return data},
      insert(row:Record<string,unknown>){rows[t].push({...row,state:'reserved'});return {}},
      update(p:object){return {match(key:Record<string,unknown>){for(const x of data)if(Object.keys(key).every(k=>x[k]===key[k]))Object.assign(x,p);return {}}}},
    }
  }} as unknown as SupabaseClient
  try {
    expect(await runSales(db)).toEqual({sent:1,errors:[]})
    inbox.push({id:'b',author_id:account_id,created:first+1,content:{text:sent[0]}})
    inbox.push({id:'c',author_id:99,created:first+2,content:{text:'Другой размер'}})
    expect((await runSales(db)).sent).toBe(0)
    inbox.pop()
    expect(await runSales(db)).toEqual({sent:1,errors:[]})
    expect((await runSales(db)).sent).toBe(0)
    expect(sent[1].replace(/\s/g,'')).toContain('290000₽')
    expect(sent.length).toBe(2)
  }finally{vi.unstubAllGlobals()}
})
