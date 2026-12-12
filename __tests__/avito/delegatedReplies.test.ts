import {expect,it} from 'vitest'
import {stillCurrent} from '@/lib/avito/delegatedReplies'
const row={inquiry_id:1,chat_id:'chat',inbound_id:'in',body:'reply',created_at:new Date(10000).toISOString()}
const client={msgId:'in',chatId:'chat',text:'Question',authorId:2,isSystem:false,at:new Date(5000).toISOString()}
it('answers only the assigned current turn',()=>{
  expect(stillCurrent([client],row,1,11000)).toBe(true)
  expect(stillCurrent([client],row,1,1000000)).toBe(false)
  expect(stillCurrent([{...client,chatId:'other'}],row,1,11000)).toBe(false)
  expect(stillCurrent([client,{...client,msgId:'next'}],row,1,11000)).toBe(false)
  expect(stillCurrent([client,{...client,msgId:'out',authorId:1}],row,1,11000)).toBe(false)
  expect(stillCurrent([{...client,msgId:'out',authorId:1},client],row,1,11000)).toBe(false)
})
