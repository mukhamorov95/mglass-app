import { describe, it, expect } from 'vitest'
import { parseMessages } from '@/lib/avito/glasmenMessenger'
import { candidate, greeting } from '@/lib/avito/salesPolicy'
const incoming = {created:100,author_id:2,content:{text:'Нужно 172 зеркала 800×1375 мм'}}
const parse = (rows:Parameters<typeof parseMessages>[0]) => parseMessages(rows,'chat')
describe('Иван — первый контакт', () => {
  it.each([
    ['Стекло 8 мм, 5 шт', 'ширин'],
    ['Зеркало ширина 800 мм', 'высот'],
    ['Стекло высотой 1200 мм, 2 шт', 'ширин'],
    ['800х1200 2 шт', 'изделие'],
    ['Зеркало 80 на 120, 2 штуки', 'Спасибо'],
    ['Зеркало 1,2 × 0,8 м, 2 шт', 'Спасибо'],
    ['Стекло 800×600, партия', 'Сколько'],
    ['Круглое зеркало диаметром 80 см, 3 шт', 'Спасибо'],
    ['Нужно 172 зеркала 800×1375 мм', 'Спасибо'],
    ['Стекло 800х600', 'Сколько'],
  ])('%s', (text, expected) => {
    const body = greeting('b2b', text)
    expect(body).toContain(expected)
    expect(body.split('?').length).toBeLessThanOrEqual(2)
  })
  it.each(['Уже купили, спасибо', 'Не нужно больше писать', 'Где мой заказ?', 'Стекло приехало разбитым'])('не начинает продажу — %s', text => {
    expect(candidate(parse([{...incoming,content:{text}}]),1,99000,[],103000)).toBeNull()
  })
})
