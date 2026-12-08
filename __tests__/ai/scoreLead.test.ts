import { describe, it, expect } from 'vitest'
import { scoreLead } from '@/lib/avito/scoreLead'
import { CORE_KEYS, MODEL_FLAGS, type LeadFlags } from '@/lib/avito/flags'

// Профиль продажника (решение владельца 07.12.2026): подготовку до менеджера делает Иван.
const PORTRAIT: LeadFlags = {
  product: true, sizes: true, params_confirmed: true, finish_known: true, address_known: true, contact: true,
}

describe('scoreLead — Иван B2C', () => {
  it('портрет: изделие, размеры, сверка, чистовая, адрес, телефон', () => {
    expect([...CORE_KEYS].sort()).toEqual(
      ['address_known', 'contact', 'finish_known', 'params_confirmed', 'product', 'sizes'])
  })

  it('спрашивает по порядку владельца', () => {
    expect(scoreLead({}).missingNext).toBe('product')
    expect(scoreLead({ product: true }).missingNext).toBe('sizes')
    expect(scoreLead({ product: true, sizes: true }).missingNext).toBe('params_confirmed')
    expect(scoreLead({ product: true, sizes: true, params_confirmed: true }).missingNext).toBe('finish_known')
    expect(scoreLead({ product: true, sizes: true, params_confirmed: true, finish_known: true }).missingNext).toBe('address_known')
    expect(scoreLead({ ...PORTRAIT, contact: false }).missingNext).toBe('contact')
  })

  it('собран портрет — менеджеру', () => {
    const s = scoreLead(PORTRAIT)
    expect(s.isHot).toBe(true)
    expect(s.reason).toContain('портрет')
    expect(s.missingNext).toBeNull()
  })

  it('чистовая не готова, но это известно — портрет собран', () => {
    expect(scoreLead({ ...PORTRAIT, stall: true }).isHot).toBe(true)
  })

  it('старые карточки: object_ready засчитывается как известная отделка', () => {
    expect(scoreLead({ ...PORTRAIT, finish_known: false, object_ready: true }).isHot).toBe(true)
  })

  it('спросил цену без адреса — Иван просит адрес, не отдаёт', () => {
    const s = scoreLead({ product: true, sizes: true, price_asked: true })
    expect(s.isHot).toBe(false)
  })

  it('спросил цену, адрес есть — менеджеру', () => {
    const s = scoreLead({ product: true, sizes: true, address_known: true, price_asked: true })
    expect(s.isHot).toBe(true)
    expect(s.reason).toContain('адрес')
  })

  it('сам готов на замер и дал телефон — менеджеру', () => {
    expect(scoreLead({ ready_measure: true, contact: true }).isHot).toBe(true)
  })

  it('дисквалификация гасит лид независимо от портрета', () => {
    const s = scoreLead({ ...PORTRAIT, not_our_profile: true })
    expect(s.disqualified).toBe(true)
    expect(s.isHot).toBe(false)
    expect(s.readiness).toBe(0)
  })

  it('readiness растёт с портретом и не выходит за 100', () => {
    const a = scoreLead({ product: true })
    const b = scoreLead({ product: true, sizes: true })
    const c = scoreLead({ product: true, sizes: true, contact: true })
    expect(b.readiness).toBeGreaterThan(a.readiness)
    expect(c.readiness).toBeGreaterThan(b.readiness)
    expect(c.readiness).toBeLessThanOrEqual(100)
  })

  it('крупную сделку ставит только код — модели флаг не показываем', () => {
    expect(MODEL_FLAGS.some(f => f.key === 'big_deal')).toBe(false)
  })
})

describe('scoreLead — Иван B2B', () => {
  it('ведёт заказ по порядку владельца', () => {
    expect(scoreLead({ b2b: true }).missingNext).toBe('spec_kind')
    expect(scoreLead({ b2b: true, spec_kind: true }).missingNext).toBe('spec_thickness')
    expect(scoreLead({ b2b: true, spec_kind: true, spec_thickness: true, spec_material: true }).missingNext).toBe('spec_edge')
  })

  it('всё ясно по заказу — менеджеру', () => {
    const s = scoreLead({
      b2b: true, spec_kind: true, spec_thickness: true, spec_material: true, spec_edge: true,
      spec_tempering: true, spec_holes: true, spec_curves: true, spec_facet: true,
    })
    expect(s.isHot).toBe(true)
    expect(s.reason).toContain('заказ')
  })

  it('чистовую и адрес у B2B не спрашивает', () => {
    const s = scoreLead({ b2b: true, product: true, sizes: true })
    expect(s.missingNext).toBe('spec_kind')
  })
})
