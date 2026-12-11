import { describe, expect, it } from 'vitest'
import { inquiryText, ivanRoute } from '@/lib/crm/ivanEstimator'
import { qualificationFlags } from '@/lib/crm/ivanQualify'

describe('Маршрут запроса цены', () => {
  const request = { price_asked: true, product: true }
  it('передаёт заказ с монтажом в розницу', () => {
    expect(ivanRoute(request, 'Душевая с монтажом')).toBe('b2c')
  })
  it('передаёт прямую поставку на производство', () => {
    expect(ivanRoute(request, 'Оптовый заказ. Закалённое стекло')).toBe('b2b')
  })
  it('спрашивает канал для одного стекла без данных о покупателе', () => {
    expect(ivanRoute(request, 'Стекло 8 мм')).toBeNull()
  })
  it('не запускает расчёт по вопросу о готовности', () => {
    expect(ivanRoute({ product: true }, 'Когда будет готова душевая?')).toBeNull()
  })
})

describe('Заявка на душевую из входящих', () => {
  it('восстанавливает признаки по извлечённому изделию, размерам и адресу', () => {
    const flags = qualificationFlags({ price_quoted: true }, {
      product: 'Стационарная душевая перегородка', sizes: 'стекло 1073×1895 мм',
    }, 'Прошу рассчитать под ключ. Тестовый адрес, ул. Примерная, дом 1.')
    expect(flags).toMatchObject({ product: true, sizes: true, address_known: true })
  })
  it('оставляет открытыми вопросы о размере и адресе, если есть только толщина и город', () => {
    const flags = qualificationFlags({}, { product: 'Стекло', sizes: '8 мм' }, 'Одинцово')
    expect(flags).toEqual({ product: true })
  })
  it('сохраняет последние условия длинной заявки и только входящие сообщения', () => {
    const event = { kind: 'message', direction: 'in', occurred_at: '2026-12-10', text: 'а'.repeat(1600) + ' без отверстий' }
    expect(inquiryText([event, { ...event, direction: 'out', text: 'ответ' }])).toBe(event.text)
  })
})
