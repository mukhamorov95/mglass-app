import { describe, it, expect } from 'vitest'
import { conversion, deltaPct, fillDays, shiftDay, sumStats, todayMoscow, inquiryOutcomes } from '@/lib/avito/stats'

const row = (date: string, v: number, c: number, f = 0) =>
  ({ date, uniq_views: v, uniq_contacts: c, uniq_favorites: f })

describe('суммы за период', () => {
  it('складывает три величины', () => {
    expect(sumStats([row('2026-12-01', 10, 2, 1), row('2026-12-02', 5, 1, 3)]))
      .toEqual({ views: 15, contacts: 3, favorites: 4 })
  })

  it('пустой период — нули, а не пустота', () => {
    expect(sumStats([])).toEqual({ views: 0, contacts: 0, favorites: 0 })
  })
})

describe('конверсия показа в обращение', () => {
  it('считает с одним знаком после запятой', () => {
    expect(conversion({ views: 193, contacts: 40, favorites: 0 })).toBe(20.7)
  })

  it('без просмотров конверсии нет — null, а не ноль', () => {
    // «0 %» читалось бы как «видели, но не пишут». Это разные беды и разное лечение.
    expect(conversion({ views: 0, contacts: 0, favorites: 0 })).toBeNull()
  })
})

describe('сравнение с прошлым периодом', () => {
  it('рост и падение', () => {
    expect(deltaPct(150, 100)).toBe(50)
    expect(deltaPct(80, 100)).toBe(-20)
  })

  it('прошлый период пустой — сравнивать не с чем', () => {
    expect(deltaPct(10, 0)).toBeNull()
  })
})

describe('даты', () => {
  it('сдвиг через границу месяца', () => {
    expect(shiftDay('2026-11-30', 1)).toBe('2026-12-01')
    expect(shiftDay('2026-12-01', -1)).toBe('2026-11-30')
  })

  it('московский день наступает раньше UTC', () => {
    expect(todayMoscow(new Date('2026-12-03T22:30:00.000Z'))).toBe('2026-12-04')
    expect(todayMoscow(new Date('2026-12-03T20:00:00.000Z'))).toBe('2026-12-03')
  })
})

describe('ряд по дням', () => {
  it('день без событий становится нулём, а не пропуском', () => {
    // Авито не возвращает пустые дни. График по сырому ответу показал бы провал
    // как отсутствие дня и сжал бы ось — падение выглядело бы ровной линией.
    const out = fillDays([row('2026-12-01', 10, 1), row('2026-12-04', 4, 0)], '2026-12-01', '2026-12-04')
    expect(out.map(d => d.date)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'])
    expect(out.map(d => d.views)).toEqual([10, 0, 0, 4])
  })

  it('период из одного дня', () => {
    expect(fillDays([], '2026-12-04', '2026-12-04')).toEqual([{ date: '2026-12-04', views: 0, contacts: 0 }])
  })
})

describe('объявление → заявки → заказы', () => {
  it('считает заявки, заказы и сумму по объявлению; заказ с двумя заявками — один раз', () => {
    const { byListing, total } = inquiryOutcomes([
      { avito_item_id: '8308282933', b2b_order_id: 10 },
      { avito_item_id: 8308282933, b2b_order_id: 10 },
      { avito_item_id: 8308282933, b2b_order_id: null },
      { avito_item_id: 8567109091, b2b_order_id: 11 },
      { avito_item_id: null, b2b_order_id: 12 },
    ], [
      { id: 10, total_after_discount: '25000.50' },
      { id: 11, total_after_discount: 1500 },
      { id: 12, total_after_discount: 9999 },
    ])
    expect(byListing.get(8308282933)).toEqual({ inquiries: 3, orders: 1, bookedAmount: 25000.5 })
    expect(byListing.get(8567109091)).toEqual({ inquiries: 1, orders: 1, bookedAmount: 1500 })
    expect(byListing.size).toBe(2)
    expect(total).toEqual({ inquiries: 4, orders: 2, bookedAmount: 26500.5 })
  })
  it('один заказ виден в каждом связанном объявлении, но общий итог его не дублирует', () => {
    const { byListing, total } = inquiryOutcomes([
      { avito_item_id: '11', b2b_order_id: 5 },
      { avito_item_id: 11, b2b_order_id: 5 },
      { avito_item_id: 12, b2b_order_id: 5 },
      { avito_item_id: 12, b2b_order_id: 6 },
    ], [
      { id: 5, total_after_discount: 10000 },
      { id: 6, total_after_discount: null },
    ])
    expect(byListing.get(11)).toEqual({ inquiries: 2, orders: 1, bookedAmount: 10000 })
    expect(byListing.get(12)).toEqual({ inquiries: 2, orders: 2, bookedAmount: 10000 })
    expect(total).toEqual({ inquiries: 4, orders: 2, bookedAmount: 10000 })
  })

  it('заказ, которого нет в выборке (архив, нет доступа), не считается', () => {
    const { byListing, total } = inquiryOutcomes([{ avito_item_id: 1, b2b_order_id: 99 }], [])
    expect(byListing.get(1)).toEqual({ inquiries: 1, orders: 0, bookedAmount: 0 })
    expect(total).toEqual({ inquiries: 1, orders: 0, bookedAmount: 0 })
  })
})
