import { describe, it, expect } from 'vitest'
import {
  isManualPriceReason, manualReasonLabel, isHandPricedItem, needsManualReason,
  itemsNeedingReason, manualReasonBlocker, reasonTally, MANUAL_PRICE_REASONS,
} from '@/lib/b2b/manualReason'

describe('причина у договорной цены (Д3)', () => {
  it('список причин закрытый, значения не повторяются', () => {
    const vals = MANUAL_PRICE_REASONS.map(r => r.value)
    expect(new Set(vals).size).toBe(vals.length)
    expect(isManualPriceReason('bargain')).toBe(true)
    expect(isManualPriceReason('как договорились')).toBe(false)
    expect(isManualPriceReason(null)).toBe(false)
  })

  it('подпись причины — для экрана, неизвестное значение подписи не получает', () => {
    expect(manualReasonLabel('remake')).toBe('Переделка / наша вина')
    expect(manualReasonLabel('что-то')).toBeNull()
  })

  it('пустая строка в поле «Итого» — это не договорная цена', () => {
    expect(isHandPricedItem({ manualTotal: '' })).toBe(false)
    expect(isHandPricedItem({ manualTotal: null })).toBe(false)
    expect(isHandPricedItem({ manualTotal: 0 })).toBe(false)
    expect(isHandPricedItem({ manualTotal: 12000 })).toBe(true)
    expect(isHandPricedItem({ manualTotal: '12000' })).toBe(true)
  })

  it('автоматическая раскладка итога причины не требует', () => {
    // Цену поставила система (lib/b2b/priceOverride.ts) и вправе пересчитать её сама.
    expect(needsManualReason({ manualTotal: 12000, manualAuto: true })).toBe(false)
    expect(needsManualReason({ manualTotal: 12000, manualAuto: false })).toBe(true)
  })

  it('причина из списка снимает требование, чужая строка — нет', () => {
    expect(needsManualReason({ manualTotal: 12000, manualReason: 'budget' })).toBe(false)
    expect(needsManualReason({ manualTotal: 12000, manualReason: 'потому что' })).toBe(true)
  })

  it('блокиратор называет номера позиций, а не внутренние id', () => {
    const items = [
      { localId: 'a', manualTotal: null },
      { localId: 'b', manualTotal: 5000 },
      { localId: 'c', manualTotal: 7000, manualReason: 'bargain' },
      { localId: 'd', manualTotal: 9000 },
    ]
    expect(itemsNeedingReason(items).map(x => x.index)).toEqual([2, 4])
    expect(manualReasonBlocker(items)).toBe('У позиций 2, 4 вписана договорная цена — укажите причину.')
    expect(manualReasonBlocker([items[0], items[2]])).toBeNull()
  })

  it('одна позиция — единственное число', () => {
    expect(manualReasonBlocker([{ manualTotal: 5000 }])).toBe('У позиции 1 вписана договорная цена — укажите причину.')
  })

  it('сводка считает только договорные цены и отделяет «без причины»', () => {
    const t = reasonTally([
      { manualTotal: 10000, manualReason: 'bargain' },
      { manualTotal: 5000,  manualReason: 'bargain' },
      { manualTotal: 30000, manualReason: 'price_error' },
      { manualTotal: 1000 },                                 // без причины
      { manualTotal: 99000, manualAuto: true },               // раскладка итога — не договорная
      { manualTotal: null,  manualReason: 'budget' },         // цены нет — не считается
    ])
    expect(t).toEqual([
      { reason: 'price_error', count: 1, sum: 30000 },
      { reason: 'bargain',     count: 2, sum: 15000 },
      { reason: 'none',        count: 1, sum: 1000 },
    ])
  })
})
