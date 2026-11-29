import { describe, it, expect } from 'vitest'
import { calcItem } from '@/lib/b2bCalculator'
import { quoteOrder, coverageOf, type OrderRow } from '@/lib/economics/orderQuote'
import { mdRate, DEFAULT_TARGET_PROFIT } from '@/lib/economics/mdRate'
import { CENTERS } from '@/lib/economics/engine/rates'
import type { Param, Reference } from '@/lib/economics/engine/reference'
import type { B2BMaterial } from '@/lib/types'
import type { StoredItem } from '@/lib/economics/facts/items'

// Все значения выдуманы: репозиторий публичный, настоящие нормы и ставки живут в базе.
const num = (lo: number, hi = lo, extra: Partial<Param> = {}): Param =>
  ({ key: '', group: 'g', label: 'l', unit: 'u', lo, hi, status: 'hypothesis', source: 's', date: '2026-11-29', ...extra })
const ref = (id: 'tech' | 'finance', params: Record<string, Param>): Reference =>
  ({ id, version: 1, date: '2026-11-29', author: 'тест', reason: 'тест', changes: [],
    params: Object.entries(params).map(([key, p]) => ({ ...p, key })) })

const TECH = ref('tech', {
  'sheet.areaM2': num(7.2225), 'cut.minPerSheet': num(20), 'cut.partsPerSheet': num(9),
  // Шлифовка и полировка различаются: без типа кромки в позиции цена обязана стать вилкой.
  'zm9.grind.6': num(2.5), 'zm9.polish.6': num(6), 'zm9.operators': num(1),
  'pack.minPerPart': num(2),
  'mat.1.price': num(600, 600, { vat: 22 }), 'mat.1.waste': num(20),
  'temper.price.6': num(400, 400, { vat: 'none' }),
})
const FIN = ref('finance', {
  ...Object.fromEntries(CENTERS.flatMap(id => [
    [`fin.center.${id}.payroll`, num(60000, 60000, { vat: 'none' })], [`fin.center.${id}.hours`, num(100)],
    [`fin.center.${id}.areaM2`, num(20)], [`fin.center.${id}.electricity`, num(1000, 1000, { vat: 'none' })],
    [`fin.center.${id}.repair`, num(0, 0, { vat: 'none' })], [`fin.center.${id}.consumables`, num(0, 0, { vat: 'none' })],
  ])),
  'fin.center.temperingLogistics.payroll': num(10000, 10000, { vat: 'none' }),
  'fin.center.purchasing.payroll': num(10000, 10000, { vat: 'none' }),
  'fin.transport.cost.fuel': num(5000, 5000, { vat: 'none' }),
  'fin.overhead.waste': num(15000, 15000, { vat: 'none' }),
  'fin.admin.payroll': num(100000, 100000, { vat: 'none' }),
  'fin.payrollTaxes': num(0, 0, { vat: 'none' }), 'fin.rent.rate': num(1000, 1000, { vat: 'none' }),
  'fin.area.current': num(520), 'fin.area.target': num(400), 'fin.machine.practicalHours': num(156),
  'fin.commission.pct': num(0),
  'fin.scn.current.shifts': num(1, 1, { attrs: { title: 'Текущий' } }),
})

const material = { id: 1, name: 'Стекло 6 мм', category: 'стекло', thickness: 6, cost_price: 700, sale_price: 2400, waste_percent: 20 } as unknown as B2BMaterial
const item = calcItem(material, 800, 600, 4, 20, true, [], false, null, []) as unknown as StoredItem
const order = (total: number): OrderRow => ({ id: 1, custom_number: '00001', total_after_discount: total, items: [item], notes: null })

describe('расчёт цены заказа по потреблению ресурсов', () => {
  it('без типа кромки граница цены — вилка, а не точка', () => {
    const q = quoteOrder({ order: order(30_000), tech: TECH, finance: FIN })
    expect(q.cost).not.toBeNull()
    expect(q.cost!.floors.production.lo).toBeLessThan(q.cost!.floors.production.hi)
    expect(q.missing.some(m => /кромк/i.test(m.what))).toBe(true)
  })

  it('упаковочные материалы — пропуск, а не ноль в себестоимости', () => {
    const q = quoteOrder({ order: order(30_000), tech: TECH, finance: FIN })
    expect(q.missing.some(m => m.what.includes('упаковочные материалы не учтены'))).toBe(true)
  })

  it('границы растут от переменных к полным расходам', () => {
    const f = quoteOrder({ order: order(30_000), tech: TECH, finance: FIN }).cost!.floors
    expect(f.variable.hi).toBeLessThanOrEqual(f.production.hi)
    expect(f.production.hi).toBeLessThanOrEqual(f.sustainable.hi)
  })

  it('какую границу покрывает цена — считается по верхнему краю вилки', () => {
    const f = quoteOrder({ order: order(1_000_000), tech: TECH, finance: FIN }).cost!.floors
    expect(coverageOf(quoteOrder({ order: order(1_000_000), tech: TECH, finance: FIN }))).toBe('sustainable')
    expect(coverageOf(quoteOrder({ order: order(100), tech: TECH, finance: FIN }))).toBe('none')
    // Цена ровно на верхней границе переменных покрывает их, но не производственную.
    const justAbove = Math.ceil(f.variable.hi * 1.22) + 1
    expect(coverageOf(quoteOrder({ order: order(justAbove), tech: TECH, finance: FIN }))).toBe('variable')
  })

  it('без финансового справочника денег нет, но минуты посчитаны', () => {
    const q = quoteOrder({ order: order(30_000), tech: TECH, finance: null })
    expect(q.cost).toBeNull()
    expect(q.moneyWhy).toMatch(/финансовый справочник/)
    expect(Object.keys(q.minutes).length).toBeGreaterThan(0)
  })

  it('рекомендованная цена появляется только со ставкой и растёт вместе с ней', () => {
    const without = quoteOrder({ order: order(30_000), tech: TECH, finance: FIN })
    expect(without.recommended).toBeNull()
    const cheap = quoteOrder({ order: order(30_000), tech: TECH, finance: FIN, mdRatePerHour: 1_000 })
    const dear = quoteOrder({ order: order(30_000), tech: TECH, finance: FIN, mdRatePerHour: 10_000 })
    expect(cheap.recommended!.price.lo).toBeLessThan(dear.recommended!.price.lo)
    // Цена = переменные + время × ставка: при нулевом времени она равнялась бы переменным.
    expect(cheap.recommended!.price.lo).toBeGreaterThan(cheap.cost!.variable.lo)
  })
})

describe('ставка «сколько нужно зарабатывать за час»', () => {
  it('это деление расходов на проданные часы, вилка — в худшую и лучшую сторону', () => {
    const r = mdRate({ monthCost: { lo: 1_000_000, hi: 1_200_000 }, soldHours: { lo: 100, hi: 200 }, profit: 0 })
    expect(r.lo).toBeCloseTo(1_000_000 / 200, 6)
    expect(r.hi).toBeCloseTo(1_200_000 / 100, 6)
    expect(r.mid).toBeCloseTo((r.lo + r.hi) / 2, 6)
    expect(r.why).toBeNull()
  })

  it('целевая прибыль поднимает ставку, и по умолчанию она нулевая', () => {
    const base = mdRate({ monthCost: { lo: 1_000_000, hi: 1_000_000 }, soldHours: { lo: 100, hi: 100 } })
    expect(base.profit).toBe(DEFAULT_TARGET_PROFIT)
    const withProfit = mdRate({ monthCost: { lo: 1_000_000, hi: 1_000_000 }, soldHours: { lo: 100, hi: 100 }, profit: 500_000 })
    expect(withProfit.lo).toBeCloseTo(15_000, 6)
    expect(withProfit.lo).toBeGreaterThan(base.lo)
  })

  it('без проданных часов и без расходов ставки нет — не ноль, а причина', () => {
    const noHours = mdRate({ monthCost: { lo: 1, hi: 1 }, soldHours: { lo: 0, hi: 0 } })
    expect(noHours.mid).toBe(0)
    expect(noHours.why).toMatch(/знаменател/)
    const noCost = mdRate({ monthCost: { lo: 0, hi: 0 }, soldHours: { lo: 10, hi: 10 } })
    expect(noCost.why).toMatch(/расходы месяца/)
  })
})
