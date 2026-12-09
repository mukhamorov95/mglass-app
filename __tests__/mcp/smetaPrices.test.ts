import { describe, it, expect } from 'vitest'
import { collectPrices, matches } from '@/lib/mcp/smetaPriceTools'

// Срез справочников прода на 09.12.2026 — то, о чём сметчик спрашивал менеджера.
const data = {
  matrix: [
    { name: 'Серебро', category: 'mirror', price_type: 'cost', waste_pct: 18, t4: 820, t5: 1115, t6: 1230 },
    { name: 'Серебро', category: 'mirror', price_type: 'sale', waste_pct: 0, t4: 1950, t6: 3250 },
  ],
  facets: [{ type_mm: 20, cost_price: 310, transport_cost: 0 }, { type_mm: 15, cost_price: 250, transport_cost: null }],
  materials: [
    { name: 'Комплектующие зеркала', category: 'зеркало', unit: 'шт', cost_price: 200, is_v2_only: true },
    { name: 'Профиль', category: 'подсветка', unit: 'п.м', cost_price: 0, is_v2_only: false },
  ],
  services: [{ name: 'Монтаж зеркала', unit: 'шт', cost_price: 4500 }],
  b2bServices: [],
}

describe('smeta_prices', () => {
  it('находит закупку зеркала и фацет, которые сметчик спрашивал у менеджера', () => {
    const p = collectPrices(data, 'зеркало серебро 4 мм фацет 20')
    expect(p).toContainEqual(expect.objectContaining({ name: 'Зеркало Серебро 4 мм', cost: 820, unit: 'м²' }))
    expect(p).toContainEqual(expect.objectContaining({ name: 'Фацет 20 мм (подрядчик)', cost: 310, unit: 'п.м' }))
  })
  it('только себестоимость: строку прайса (sale) не отдаёт', () => {
    expect(collectPrices(data, 'серебро').some(r => r.cost === 1950)).toBe(false)
  })
  it('строки без цены пропускает, монтаж находит', () => {
    const p = collectPrices(data, 'монтаж профиль')
    expect(p.map(r => r.name)).toEqual(['Монтаж зеркала'])
  })
  it('пустой запрос — весь справочник', () => {
    expect(collectPrices(data, '').length).toBe(3 + 2 + 1 + 1)
  })
  it('слова в разных формах находят друг друга', () => {
    expect(matches('Комплектующие зеркала', 'зеркало')).toBe(true)
    expect(matches('Фацет 20 мм', 'фацета')).toBe(true)
    expect(matches('Монтаж зеркала', 'клей')).toBe(false)
  })
})
