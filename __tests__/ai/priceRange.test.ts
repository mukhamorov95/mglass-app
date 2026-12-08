import { describe, it, expect, vi } from 'vitest'
import { parseSizes, detectProduct, detectColor, priceRange, priceRangeBrief } from '@/lib/avito/priceRange'
import { turnBrief } from '@/lib/ai-tools/avitoManagerRuntime'

describe('priceRange', () => {
  it('разбирает размеры в разных записях', () => {
    expect(parseSizes('нужна душевая 90х190')).toEqual({ width: 90, height: 190 })
    expect(parseSizes('1200 на 2000 мм')).toEqual({ width: 1200, height: 2000 })
    expect(parseSizes('80*60 см')).toEqual({ width: 80, height: 60 })
    expect(parseSizes('просто зеркало')).toBeNull()
  })

  it('узнаёт изделие и цвет', () => {
    expect(detectProduct('Душевая перегородка в нишу')).toBe('shower')
    expect(detectProduct('зеркало с подсветкой')).toBe('mirror')
    expect(detectProduct('стол')).toBeNull()
    expect(detectColor('фурнитура чёрная')).toBe('black')
    expect(detectColor('без пожеланий')).toBe('chrome')
  })

  it('душевая: нижняя — обычное стекло и бюджет, верхняя — осветлённое и стандарт в цвете клиента', async () => {
    const calc = vi.fn(async (_t: string, _w: number, _h: number, o?: { tier?: string }) =>
      ({ price: 0, finalPrice: o?.tier === 'budget' ? 41_230 : 63_870, description: '', margin: 0.3 }))
    const r = await priceRange('Душевая в золоте 90х190, хочу осветлённое', {}, calc)
    expect(r).toMatchObject({ product: 'shower', low: 41_000, high: 64_000 })
    expect(calc).toHaveBeenCalledWith('shower', 90, 190, expect.objectContaining({ tier: 'budget', glassType: 'М1 прозрачное', hardwareColor: 'chrome' }))
    expect(calc).toHaveBeenCalledWith('shower', 90, 190, expect.objectContaining({ tier: 'standard', glassType: 'Осветлённое CrystalVision', hardwareColor: 'gold' }))
  })

  it('без размеров или изделия вилки нет', async () => {
    const calc = vi.fn()
    expect(await priceRange('сколько стоит душевая?', {}, calc)).toBeNull()
    expect(calc).not.toHaveBeenCalled()
  })

  it('калькулятор не посчитал — вилки нет', async () => {
    expect(await priceRange('зеркало 60х80', {}, async () => null)).toBeNull()
  })

  it('вилка попадает в брифинг только частному клиенту', () => {
    const r = { product: 'mirror' as const, low: 12_000, high: 18_500, withMounting: true, lowLabel: 'обычное зеркало', highLabel: 'осветлённое зеркало' }
    expect(priceRangeBrief(r)).toContain('от 12 000 ₽')
    expect(turnBrief({}, {}, 160, [], r)).toContain('Вилка цены')
    expect(turnBrief({ b2b: true }, {}, 160, [], r)).not.toContain('Вилка цены')
    expect(turnBrief({}, {}, 160)).not.toContain('Вилка цены')
  })
})
