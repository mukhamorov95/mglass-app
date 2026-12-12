import { describe, it, expect } from 'vitest'
import { parseMessages } from '@/lib/avito/glasmenMessenger'
import { candidate, greeting, priceReply } from '@/lib/avito/salesPolicy'
import { ivanRoute } from '@/lib/crm/ivanEstimator'

const hello = greeting('b2b','Нужно 172 зеркала 800×1375 мм')
const incoming = {created:100,author_id:2,content:{text:'Нужно 172 зеркала 800×1375 мм'}}
const outgoing = {created:102,author_id:1,content:{text:hello}}
const ledger = [{action:'welcome' as const,state:'sent',body:hello}]
const parse = (rows:Parameters<typeof parseMessages>[0]) => parseMessages(rows,'chat')
describe('Продажник Авито',()=>{
  it('передаёт цену с установкой сметчику розницы',()=>{
    expect(ivanRoute({},'Перегородка 1050/860 высота 2000 цена с установкой')).toBe('b2c')
  })
  it('не спрашивает размеры и количество второй раз',()=>{
    expect(hello).not.toContain('?')
    expect(candidate(parse([incoming]),1,99000,[],103000)?.action).toBe('welcome')
    expect(candidate(parse([incoming,outgoing]),1,99000,ledger,103000)?.action).toBe('price')
  })
  it('видит новую спецификацию после приветствия',()=>{
    const newer = {...incoming,created:104,content:{text:'Измените ширину на 750'}}
    expect(candidate(parse([incoming,outgoing,newer]),1,99000,ledger,105000)?.text).toContain('750')
  })
  it('блокирует старый чат, системное, фото, менеджера, отказ и повтор',()=>{
    for (const rows of [[outgoing],[{...incoming,type:'system'}],[{...incoming,content:{},type:'image'}],
      [incoming,outgoing],[{...incoming,content:{text:'не пишите'}}]]) {
      expect(candidate(parse(rows),1,99000,[],105000)).toBeNull()
    }
    expect(candidate(parse([incoming]),1,101000,[],105000)).toBeNull()
    expect(candidate(parse([incoming,outgoing,{...outgoing,content:{text:'Менеджер'}}]),1,99000,ledger,105000)).toBeNull()
    for (const state of ['sent','review','reserved'])
      expect(candidate(parse([incoming,outgoing]),1,99000,[...ledger,{action:'price',state,body:'цена'}],105000)).toBeNull()
  })
  it('показывает только положительную продажную сумму',()=>{
    expect(priceReply('b2b',290000)?.replace(/\s/g,' ')).toBe('Стоимость изготовления по вашему запросу — 290 000 ₽. Прислать подробный расчёт?')
    for (const n of [0,-1,NaN,Infinity]) expect(priceReply('b2c',n)).toBeNull()
  })
})
