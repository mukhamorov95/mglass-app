import { describe, it, expect } from 'vitest'
import { IP_RATES } from '@/lib/smeta'
import { smetaShowerQuote } from '@/lib/configurator/smetaQuote'

// Эталон — смета 0245 (08.12.2026), М4: ниша 1 450, дверь 650, высота 2 200, 2 петли, чёрная фурнитура.
// Стекло 3,07 м² по 7 509 × 0,8 + 4 выреза = 20 443 ₽, фурнитура Ханкорп −25 % = 16 162 ₽.
// В заказе две душевые: замер и доставка делятся на 2.
describe('цена конфигуратора сметчиком от ИП', () => {
  const q = smetaShowerQuote({ glassCost: 20443, hardwareCost: 16162, sections: 3 }, IP_RATES, { orderItems: 2 })

  // В смете итог — сумма строк, каждая округлена до 10 ₽ (126 690). Здесь цена от всей
  // себестоимости сразу: 126 695,48 → 126 700. Расхождение — только округление.
  it('сходится со сметой 0245: ≈126 690 ₽ при 40 %, ≈104 270 ₽ при 30 %', () => {
    expect(q.cost).toBe(56108)
    expect(q.priceTarget).toBe(126700)
    expect(Math.abs(q.priceTarget! - 126690)).toBeLessThanOrEqual(10)
    expect(Math.abs(q.priceMin! - 104270)).toBeLessThanOrEqual(10)
    expect(q.missing).toEqual([])
  })

  it('монтаж и доставка под той же маржой, а не сверху', () => {
    const noWork = smetaShowerQuote({ glassCost: 20443, hardwareCost: 16162, sections: 3 }, IP_RATES, { orderItems: 2, withDelivery: false })
    // доставка 1 750 ₽ себестоимости → в цене ×1,05/0,465 ≈ 3 950 ₽
    expect(q.priceTarget! - noWork.priceTarget!).toBeGreaterThan(3900)
    expect(q.priceTarget! - noWork.priceTarget!).toBeLessThan(4000)
  })

  it('одна душевая в заказе несёт замер и доставку целиком', () => {
    const one = smetaShowerQuote({ glassCost: 20443, hardwareCost: 16162, sections: 3 }, IP_RATES)
    expect(one.priceTarget!).toBeGreaterThan(q.priceTarget!)
  })
})
