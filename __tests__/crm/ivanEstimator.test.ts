import { describe, expect, it } from 'vitest'
import { ivanRoute } from '@/lib/crm/ivanEstimator'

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
