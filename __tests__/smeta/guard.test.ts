import { describe, expect, it } from 'vitest'
import { b2bOrderMargin, marginGate, OOO_RATES } from '@/lib/smeta'

describe('защита от продажи в минус', () => {
  it('уровни по ставкам: минимум 30, пол 25', () => {
    const m = { min: 30, floor: 25 }
    expect(marginGate(41, m)).toBe('ok')
    expect(marginGate(30, m)).toBe('ok')
    expect(marginGate(27, m)).toBe('rop')
    expect(marginGate(10, m)).toBe('owner')
    expect(marginGate(-0.1, m)).toBe('below_cost')
  })

  // Стекло 12 200 ₽ с НДС (входной 2 200), закалка 3 000, доставка на закалку 500, кромка 1 000 (цех).
  const items = [{ costMaterial: 12200, costTempering: 3000, costTransport: 500, costEdge: 1000 }]

  it('кромка цеха не входит в переменные, брак 3% входит', () => {
    const g = b2bOrderMargin(items, 40000, OOO_RATES)!
    // переменные: 12 200 + 3 000 + 500 + брак 3% от 15 700 (471) = 16 171
    expect(g.cost).toBe(16171)
    expect(g.level).toBe('ok')
  })

  it('цена ниже переменных — below_cost', () => {
    const g = b2bOrderMargin(items, 15000, OOO_RATES)!
    expect(g.marginPct).toBeLessThan(0)
    expect(g.level).toBe('below_cost')
  })

  it('без себестоимости в позициях — не судим', () => {
    expect(b2bOrderMargin([{ costEdge: 500 }], 10000)).toBeNull()
    expect(b2bOrderMargin(null, 10000)).toBeNull()
  })
})
