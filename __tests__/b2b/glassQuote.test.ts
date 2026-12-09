import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase-service', () => ({ createServiceClient: () => ({ from: () => ({ insert: async () => ({}) }) }) }))

import { DEFAULT_B2B_RATES } from '@/lib/b2b/rates'
import { glassQuote, layoutSvg, specFromLines } from '@/lib/b2b/glassQuote'
import { quote } from '@/lib/b2b/quoter'
import { readLines } from '@/lib/mcp/b2bTools'
import { TOOLS } from '@/lib/mcp/tools'
import type { B2BMaterial } from '@/lib/types'

const mat = (over: Partial<B2BMaterial>): B2BMaterial => ({
  id: 1, name: 'Прозрачное М1', category: 'стекло', thickness: 4,
  cost_price: 900, sale_price: 1800, vat_rate: 22, waste_percent: 10,
  active: true, passthrough: false, notes: null, created_at: '2026-01-01',
  sheet_width: 3210, sheet_height: 2250, pattern_direction: 'none',
  ...over,
} as B2BMaterial)

const MATERIALS = [
  mat({ id: 1, thickness: 4 }),
  mat({ id: 3, thickness: 6, sale_price: 2200, cost_price: 1300 }),
  mat({ id: 5, name: 'Серебро', category: 'зеркало', thickness: 4, sale_price: 2400 }),
]
const deps = { materials: MATERIALS, rates: DEFAULT_B2B_RATES }

describe('Просчёт резки B2B (воронка «Производство»)', () => {
  it('цена клиенту — ровно та, что у сметчика; себестоимость и маржа рядом', () => {
    const spec = specFromLines([
      { material: 'прозрачное', thickness: 6, width: 1000, height: 800, quantity: 4, tempered: true },
      { material: 'зеркало', thickness: 4, width: 600, height: 400, quantity: 2 },
    ])
    const out = glassQuote(spec, deps)
    const plain = quote(spec, deps)
    expect(out.result).toEqual(plain)
    expect(out.result.kind).toBe('quote')
    if (out.result.kind !== 'quote') return
    expect(out.totals!.price).toBe(out.result.total)
    expect(out.costs!.every(c => c.cost > 0 && c.cost < c.price)).toBe(true)
    expect(out.totals!.marginPct).toBeGreaterThan(0)
  })

  it('раскрой: листы 3210×2250 и деловой остаток габаритом, а не м²', () => {
    const out = glassQuote(specFromLines([{ material: 'прозрачное', thickness: 4, width: 1500, height: 1000, quantity: 2 }]), deps)
    expect(out.layouts).toHaveLength(1)
    const L = out.layouts[0]
    expect(L.sheet).toContain('3210×2250')
    expect(L.sheetsNeeded).toBe(1)
    expect(L.sheets[0].pieces).toHaveLength(2)
    expect(L.sheets[0].offcuts.length).toBeGreaterThan(0)
    for (const o of L.sheets[0].offcuts) {
      expect(o.size).toMatch(/^\d+×\d+ мм$/)
      expect(Math.min(o.w, o.h)).toBeGreaterThanOrEqual(400)
    }
    expect(L.sheetsCost).toBe(Math.round(3.21 * 2.25 * 900))
    expect(layoutSvg(out.layouts)).toContain('Деловой остаток')
  })

  it('неполное или невозможное — без цены и без раскроя', () => {
    const r12 = glassQuote(specFromLines([{ material: 'прозрачное', thickness: 12, width: 500, height: 500 }]), deps)
    expect(r12.result.kind).toBe('refused')
    expect(r12.layouts).toEqual([])
    expect(r12.costs).toBeNull()
  })

  it('разбор позиций проверяет ввод', () => {
    expect(() => readLines([])).toThrow()
    expect(() => readLines([{ material: 'пластик', thickness: 4, width: 1, height: 1 }])).toThrow(/material/)
    expect(readLines([{ material: 'Осветленное', thickness: 4, width: 500, height: 400 }])[0].material).toBe('осветлённое')
  })

  it('инструменты воронки — только чтение и стоят до действий', () => {
    const names = TOOLS.map(t => t.name)
    for (const n of ['b2b_inquiries', 'b2b_glass_quote']) expect(TOOLS.find(t => t.name === n)?.readOnly).toBe(true)
    expect(names.indexOf('b2b_glass_quote')).toBeLessThan(names.indexOf('create_installation'))
  })
})
