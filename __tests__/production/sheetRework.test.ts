import { describe, it, expect } from 'vitest'
import { replacementPieces, replacementPlan, replacementText, type StageTask } from '@/lib/production/sheetRework'

const task = (p: Partial<StageTask> & { stage_key: string; sequence_order: number }): StageTask => ({
  id: p.sequence_order, pieces_total: 39, pieces_done: 39, ...p,
})

const route = (done: Record<string, number>): StageTask[] => [
  task({ stage_key: 'cutting', sequence_order: 1, pieces_done: done.cutting ?? 0 }),
  task({ stage_key: 'polishing', sequence_order: 2, pieces_done: done.polishing ?? 0 }),
  task({ stage_key: 'tempering', sequence_order: 3, pieces_done: done.tempering ?? 0 }),
  task({ stage_key: 'packaging', sequence_order: 4, pieces_done: done.packaging ?? 0 }),
]

describe('Л6 — брак по листу', () => {
  it('один разбитый лист добавляет один номер, а не переоткрывает позицию', () => {
    const plan = replacementPlan(route({ cutting: 39, polishing: 39, tempering: 20 }), 1)
    expect(plan.total).toBe(40)
    expect(plan.pieces).toEqual([40])
    expect(plan.reopened.map(t => t.stage_key)).toEqual(['cutting', 'polishing'])
  })

  it('этап, который и так был не пройден, в переоткрытые не попадает', () => {
    const plan = replacementPlan(route({ cutting: 39, polishing: 10 }), 1)
    expect(plan.reopened.map(t => t.stage_key)).toEqual(['cutting'])
  })

  it('разбито трое — три новых номера подряд', () => {
    const plan = replacementPlan(route({ cutting: 39 }), 3)
    expect(plan.total).toBe(42)
    expect(plan.pieces).toEqual([40, 41, 42])
  })

  it('позиция без счёта по листам — развилка, а не поломка: зовём прежнюю переделку', () => {
    const old = [task({ stage_key: 'cutting', sequence_order: 1, pieces_total: null, pieces_done: 0 })]
    const plan = replacementPlan(old, 1)
    expect(plan.unsupported).toBe(true)
    expect(plan.pieces).toEqual([])
    expect(replacementText(plan, 39)).toBeNull()
  })

  it('ноль разбитых — ничего не меняется', () => {
    const plan = replacementPlan(route({ cutting: 39 }), 0)
    expect(plan.total).toBe(0)
    expect(plan.reopened).toEqual([])
    expect(replacementText(plan, 39)).toBeNull()
  })

  it('текст называет и сколько пошло заново, и номера новых листов', () => {
    expect(replacementText(replacementPlan(route({ cutting: 39 }), 1), 39)).toBe('1 лист из 39 пошёл заново — № 40')
    expect(replacementText(replacementPlan(route({ cutting: 39 }), 2), 39)).toContain('№ 40, 41')
  })

  it('порядок переоткрытых — по маршруту, а не по тому, как легли строки', () => {
    const shuffled = [...route({ cutting: 39, polishing: 39, tempering: 39 })].reverse()
    expect(replacementPlan(shuffled, 1).reopened.map(t => t.stage_key)).toEqual(['cutting', 'polishing', 'tempering'])
  })

  it('наклейки печатаются только на замены, а не на всю пачку заново', () => {
    expect(replacementPieces(39, 40)).toEqual([40])
    expect(replacementPieces(39, 42)).toEqual([40, 41, 42])
    expect(replacementPieces(39, 39)).toEqual([])
    expect(replacementPieces(39, null)).toEqual([])
  })
})
