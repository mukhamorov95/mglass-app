import { describe, expect, it } from 'vitest'
import { amoResponsible, toDeals, type AmoLeadRaw } from '@/lib/crm/amoLink'

const lead = (p: Partial<AmoLeadRaw> & { id: number }): AmoLeadRaw => ({
  name: `Сделка ${p.id}`, price: 50000, responsible_user_id: 1, pipeline_id: 10, status_id: 100,
  created_at: 1_764_000_000, updated_at: 1_764_000_000, closed_at: null, ...p,
})
const stages = new Map([['10:100', { pipeline: 'Продажи', stage: 'Замер назначен' }]])
const names = new Map([[1, 'Яна'], [2, 'Алина']])

describe('сделки клиента из amoCRM', () => {
  it('открытые сверху, внутри — свежие; этап, ответственный и ссылка', () => {
    const deals = toDeals([
      lead({ id: 1, status_id: 142, updated_at: 1_765_000_000 }),
      lead({ id: 2, updated_at: 1_764_500_000, responsible_user_id: 2 }),
      lead({ id: 3, updated_at: 1_764_100_000 }),
    ], stages, names, 'x.amocrm.ru')
    expect(deals.map(d => d.id)).toEqual([2, 3, 1])
    expect(deals[0]).toMatchObject({ stage: 'Замер назначен', pipeline: 'Продажи', responsible: 'Алина', closed: false, url: 'https://x.amocrm.ru/leads/detail/2' })
    expect(deals[2]).toMatchObject({ stage: 'Успешно реализовано', closed: true, won: true })
  })

  it('чей клиент: открытая сделка, иначе последняя закрытая, иначе ответственный контакта', () => {
    const open = toDeals([lead({ id: 1, status_id: 143, responsible_user_id: 1 }), lead({ id: 2, responsible_user_id: 2 })], stages, names, 'x')
    expect(amoResponsible(open, 9)).toBe(2)
    const closedOnly = toDeals([lead({ id: 1, status_id: 143, responsible_user_id: 1 })], stages, names, 'x')
    expect(amoResponsible(closedOnly, 9)).toBe(1)
    expect(amoResponsible([], 9)).toBe(9)
    expect(amoResponsible([], null)).toBeNull()
  })
})
