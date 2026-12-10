import { expect,it } from 'vitest'
import { callbackOutcome } from '@/lib/contactWidget/callbackJournal'
const phone='0000000000'
const call={uuid:'example',hangup_cause:'NORMAL_CLEARING',talk_sec:0,raw:{end_stamp:100,events:[{type:'user',number:'103',answered_stamp:90},{type:'transfer',number:phone}]}}
it('различает ответ менеджера и разговор с клиентом',()=>{
  expect(callbackOutcome(call,'103',phone)).toBe('Клиент не ответил')
  expect(callbackOutcome({...call,talk_sec:12},'103',phone)).toBe('Разговор состоялся')
  expect(callbackOutcome({...call,hangup_cause:'NO_ANSWER',raw:{end_stamp:100,events:[{type:'user',number:'103'}]}},'103',phone)).toBe('Менеджер не ответил')
  expect(callbackOutcome({...call,raw:{events:[]}},'103',phone)).toBeNull()
})
