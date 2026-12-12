import { describe, expect, it } from 'vitest'
import { buildColumns, columnTotal, matchCard, taskState, toCard, WON, LOST, type AmoBoardLead, type BoardCard } from '@/lib/crm/pipelineBoard'

const NOW = Date.parse('2026-12-07T09:00:00Z') // 12:00 МСК

const lead = (o: Partial<AmoBoardLead> = {}): AmoBoardLead => ({
  id: 1, name: 'Душевая', price: 120000, responsible_user_id: 7, pipeline_id: 1, status_id: 10,
  created_at: NOW / 1000 - 86400, updated_at: NOW / 1000, closed_at: null, closest_task_at: null,
  custom_fields_values: [
    { field_name: 'ИСТОЧНИК СДЕЛКИ', values: [{ value: 'Авито' }] },
    { field_name: 'Тип изделия', values: [{ value: 'Душевая' }, { value: 'Зеркало' }] },
    { field_name: 'Номер заказа', values: [{ value: '0912' }] },
  ],
  _embedded: { tags: [{ name: 'Дизайнер' }], contacts: [{ id: 5, is_main: true }] },
  ...o,
})

const contacts = new Map([[5, { id: 5, name: 'Клиент', phones: ['9161234567'] }]])
const card = (o: Partial<AmoBoardLead> = {}) => toCard(lead(o), contacts, new Map([[7, 'Яна']]), new Map([[3, 'Дорого']]), 'x.amocrm.ru', NOW)

describe('воронка amo: карточка', () => {
  it('берёт контакт, поля и ответственного', () => {
    const c = card()
    expect(c).toMatchObject({ contact: 'Клиент', source: 'Авито', product: 'Душевая, Зеркало', orderNo: '0912', responsible: 'Яна', tags: ['Дизайнер'], taskState: 'none' })
    expect(c.url).toBe('/crm/lead/1')
  })

  it('задача: нет / просрочена / сегодня по Москве / позже', () => {
    expect(taskState(null, NOW)).toBe('none')
    expect(taskState(NOW / 1000 - 60, NOW)).toBe('late')
    expect(taskState(Date.parse('2026-12-07T20:30:00Z') / 1000, NOW)).toBe('today') // 23:30 МСК
    expect(taskState(Date.parse('2026-12-07T21:30:00Z') / 1000, NOW)).toBe('future') // 00:30 МСК завтра
  })

  it('нулевой бюджет — без бюджета, причина отказа по id', () => {
    expect(card({ price: 0 }).price).toBeNull()
    expect(card({ status_id: LOST, loss_reason_id: 3 }).lossReason).toBe('Дорого')
  })
})

describe('воронка amo: колонки и фильтр', () => {
  it('порядок по sort, пустое «Неразобранное» скрыто, закрытые помечены', () => {
    const cols = buildColumns(
      [{ id: WON, name: 'Успешно', sort: 10000 }, { id: 10, name: 'Проработка', sort: 20 }, { id: 9, name: 'Неразобранное', sort: 10 }, { id: LOST, name: 'Не реализовано', sort: 11000 }],
      [card(), card({ id: 2, status_id: WON, closed_at: NOW / 1000 })],
    )
    expect(cols.map(c => [c.name, c.kind, c.cards.length])).toEqual([['Проработка', 'open', 1], ['Успешно', 'won', 1], ['Не реализовано', 'lost', 0]])
    expect(cols[0].zone).toBe(1)
    expect(columnTotal(cols[0].cards)).toBe(120000)
  })

  it('поиск по телефону, имени, тегу без регистра и ё', () => {
    const c = card()
    expect(matchCard(c, { q: '1234567' }, NOW)).toBe(true)
    expect(matchCard(c, { q: 'клиент душ' }, NOW)).toBe(true)
    expect(matchCard(c, { q: 'дизайнер' }, NOW)).toBe(true)
    expect(matchCard(c, { q: 'партнёр' }, NOW)).toBe(false)
    expect(matchCard(c, { responsibles: ['Яна'] }, NOW)).toBe(true)
    expect(matchCard(c, { responsibles: ['Семён'] }, NOW)).toBe(false)
  })

  it('фильтры: тег, изделие, бюджет, задачи, свежесть', () => {
    const c: BoardCard = card()
    expect(matchCard(c, { tags: ['дизайнер'] }, NOW)).toBe(true)
    expect(matchCard(c, { products: ['Зеркало'] }, NOW)).toBe(true)
    expect(matchCard(c, { products: ['Лофт'] }, NOW)).toBe(false)
    expect(matchCard(c, { priceFrom: 150000 }, NOW)).toBe(false)
    expect(matchCard(c, { task: 'none' }, NOW)).toBe(true)
    expect(matchCard(c, { task: 'late' }, NOW)).toBe(false)
    expect(matchCard(c, { noBudget: true }, NOW)).toBe(false)
    expect(matchCard(c, { createdDays: 7 }, NOW)).toBe(true)
    expect(matchCard(card({ created_at: NOW / 1000 - 10 * 86400 }), { createdDays: 7 }, NOW)).toBe(false)
  })
})

describe('inAppLeadUrl', () => {
  it('ссылку на сделку amo превращает в карточку приложения, остальное не трогает', async () => {
    const { inAppLeadUrl } = await import('@/lib/crm/pipelineBoard')
    expect(inAppLeadUrl('https://x.amocrm.ru/leads/detail/42')).toBe('/crm/lead/42')
    expect(inAppLeadUrl('https://x.amocrm.ru/contacts/detail/42')).toBe('https://x.amocrm.ru/contacts/detail/42')
    expect(inAppLeadUrl('/crm/deal/5')).toBe('/crm/deal/5')
    expect(inAppLeadUrl(null)).toBe(null)
  })
})

it('отделяет текущие сделки от снимка amo и сохраняет остальные фильтры', () => {
  const amo = card()
  const app = { ...amo, origin: 'app' as const }
  expect(matchCard(amo, { origin: 'app' }, NOW)).toBe(false)
  expect(matchCard(app, { origin: 'amo' }, NOW)).toBe(false)
  expect(matchCard(app, { origin: 'app', task: 'none' }, NOW)).toBe(true)
  expect(matchCard(app, { origin: 'app', task: 'late' }, NOW)).toBe(false)
  expect(matchCard(amo, { origin: 'all' }, NOW)).toBe(true)
})
