import { describe, it, expect } from 'vitest'
import { formatClientContext } from '@/lib/crm/ivanContextFormat'
import { stripPromises, HAND_OVER } from '@/lib/ai-tools/avitoGuards'
import type { AmoDeal } from '@/lib/crm/amoLink'

const deal = (p: Partial<AmoDeal>): AmoDeal => ({ id: 1, name: 'Зеркала ЖК', price: 90000, stage: 'Заказ в работе', pipeline: 'Продажи', closed: false, won: false, responsibleAmoId: 1, responsible: 'Александра', updatedAt: '2026-12-08T10:00:00Z', url: '', ...p })

describe('контекст клиента для Ивана', () => {
  it('новое обращение без сделок', () => {
    expect(formatClientContext([], [], null)).toBe('Сделок нет — это новое обращение.')
  })
  it('этап, ответственный, без сумм; открытые выше закрытых', () => {
    const t = formatClientContext([], [deal({ id: 2, name: 'Старая', closed: true, won: true, updatedAt: '2026-12-09T00:00:00Z' }), deal({})], null)
    expect(t.indexOf('Зеркала ЖК')).toBeLessThan(t.indexOf('Старая'))
    expect(t).toContain('ответственный — Александра')
    expect(t).toContain('этап «Заказ в работе»')
    expect(t).not.toContain('90000')
  })
  it('amo не ответил — не квалифицировать заново', () => {
    expect(formatClientContext([], [], 'timeout')).toContain('не квалифицируй')
  })
  it('сделка приложения: изделие, этап, адрес; архивные не показываются', () => {
    const t = formatClientContext([
      { title: 'Душевая', product: 'душевая', stage: 'Замер назначен', address: 'Мытищи', lost_at: null, won_at: null, archived_at: null },
      { title: 'Архив', product: null, stage: null, address: null, lost_at: null, won_at: null, archived_at: '2026-12-01' },
    ], [], null)
    expect(t).toContain('этап «Замер назначен»')
    expect(t).toContain('адрес объекта: Мытищи')
    expect(t).not.toContain('Архив')
  })
})

describe('запрет обещаний', () => {
  it('убирает обещание срока и действия, оставляет остальное', () => {
    const r = stripPromises('Здравствуйте! Уточню у монтажников и вернусь сегодня до 18:00. Это зеркало с подсветкой?')
    expect(r.hits).toBe(1)
    expect(r.text).toBe(`Здравствуйте! ${HAND_OVER} Это зеркало с подсветкой?`)
  })
  it('пришлю/исправлю — одна передача менеджеру на всё', () => {
    const r = stripPromises('Пришлю расчёт завтра. Исправлю договор.')
    expect(r.hits).toBe(2)
    expect(r.text).toBe(HAND_OVER)
  })
  it('«передам менеджеру» и вопрос не трогает', () => {
    const s = 'Передам менеджеру, он подтвердит время. Подскажите адрес?'
    expect(stripPromises(s)).toEqual({ text: s, hits: 0 })
  })
})

it('не обещает проверить склад и не теряет вопрос по образцу', () => {
  const result = stripPromises('Уточняю на производстве остаток и отпишусь. Какой образец нужен?')
  expect(result).toEqual({ text: HAND_OVER + ' Какой образец нужен?', hits: 1 })
  expect(stripPromises('Я отпишусь.').hits).toBe(1)
  expect(stripPromises('Уточню у менеджера.').hits).toBe(0)
})
