import { describe, it, expect } from 'vitest'
import { buildFromModel } from '@/components/configurator/scene/assembly'
import { M_MODELS } from '@/lib/configurator/arrangement'
import { schemeData } from '@/components/configurator/MountingScheme'

const model = (code: string) => M_MODELS.find(m => m.code === code)!

describe('монтажная схема', () => {
  it('М4: стёкла пронумерованы слева направо, дверь в середине', () => {
    const a = buildFromModel(model('М4'), { width: 1500, height: 2000, doorWidth: 600 }, 8, false, {}, {})
    const { segs, legend } = schemeData(a)
    const byN = segs.slice().sort((p, q) => p.n - q.n)
    expect(byN.map(s => s.role)).toEqual(['fixed', 'door', 'fixed'])
    expect(legend).toContain('2 — Дверь, 600 мм')
    expect(legend.some(l => l.startsWith('Петля — 2'))).toBe(true)
  })
  it('каждая модель даёт уникальные номера стёкол', () => {
    for (const m of M_MODELS) {
      const a = buildFromModel(m, { width: 1400, height: 2000, width2: 900, doorWidth: 600 }, 8, false, {}, {})
      const ns = schemeData(a).segs.map(s => s.n).sort((p, q) => p - q)
      expect(ns).toEqual(ns.map((_, i) => i + 1))
    }
  })
})
