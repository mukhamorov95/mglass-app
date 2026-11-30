import { describe, it, expect } from 'vitest'
import { checkPart, verdictFor, thicknessCovered } from '../lib/manufacturability/rules'

const find = (p: Parameters<typeof checkPart>[0], key: string) =>
  checkPart(p).find((r) => r.key === key)

describe('изготовимость: отверстия', () => {
  const base = { width: 600, height: 1800, thickness: 8 }

  it('узкая деталь с отверстием отклоняется: W < 8t', () => {
    const r = find({ ...base, width: 50, holes: [{ d: 10, n: 1 }] }, 'hole.min_width_of_part')
    expect(r?.status).toBe('fail')
    expect(r?.detail).toContain('64')
  })

  it('широкая деталь проходит', () => {
    expect(find({ ...base, holes: [{ d: 10, n: 1 }] }, 'hole.min_width_of_part')?.status).toBe('pass')
  })

  it('диаметр больше W/3 отклоняется', () => {
    const r = find({ ...base, width: 120, holes: [{ d: 60, n: 1 }] }, 'hole.max_diameter_vs_width')
    expect(r?.status).toBe('fail')
  })

  it('минимальный диаметр при t 3–5 — не меньше 5 мм', () => {
    expect(find({ ...base, thickness: 4, holes: [{ d: 4, n: 1 }] }, 'hole.min_diameter')?.status).toBe('fail')
    expect(find({ ...base, thickness: 4, holes: [{ d: 5, n: 1 }] }, 'hole.min_diameter')?.status).toBe('pass')
  })

  it('минимальный диаметр при t 6–19 — не меньше t', () => {
    expect(find({ ...base, thickness: 10, holes: [{ d: 8, n: 1 }] }, 'hole.min_diameter')?.status).toBe('fail')
    expect(find({ ...base, thickness: 10, holes: [{ d: 10, n: 1 }] }, 'hole.min_diameter')?.status).toBe('pass')
  })

  it('толщина вне 3–19 не получает вердикт по диаметру', () => {
    const r = find({ ...base, thickness: 24, holes: [{ d: 24, n: 1 }] }, 'hole.min_diameter')
    expect(r?.status).toBe('not_checkable')
  })

  it('отступ от края: 1,5t до 6 мм, 2t от 8 мм', () => {
    expect(find({ ...base, thickness: 6, holes: [{ d: 6, n: 1 }], holeEdgeOffsets: [8] }, 'hole.edge_offset')?.status).toBe('fail')
    expect(find({ ...base, thickness: 6, holes: [{ d: 6, n: 1 }], holeEdgeOffsets: [9] }, 'hole.edge_offset')?.status).toBe('pass')
    expect(find({ ...base, thickness: 8, holes: [{ d: 8, n: 1 }], holeEdgeOffsets: [15] }, 'hole.edge_offset')?.status).toBe('fail')
    expect(find({ ...base, thickness: 8, holes: [{ d: 8, n: 1 }], holeEdgeOffsets: [16] }, 'hole.edge_offset')?.status).toBe('pass')
  })
})

describe('изготовимость: чего нет в заказе', () => {
  const holed = { width: 600, height: 1800, thickness: 8, holes: [{ d: 10, n: 3 }] }

  it('отступ от края без данных — not_checkable, а не pass', () => {
    const r = find(holed, 'hole.edge_offset')
    expect(r?.status).toBe('not_checkable')
    expect(r?.missing).toContain('a —')
  })

  it('расстояние между отверстиями спрашивается только когда их больше одного', () => {
    expect(find(holed, 'hole.gap_between')?.status).toBe('not_checkable')
    expect(find({ ...holed, holes: [{ d: 10, n: 1 }] }, 'hole.gap_between')).toBeUndefined()
  })

  it('вырез, у которого есть только счётчик, не проверяется', () => {
    const r = find({ width: 600, height: 1800, thickness: 8, cutoutCount: 2 }, 'cutout.geometry')
    expect(r?.status).toBe('not_checkable')
    expect(r?.detail).toContain('только количество')
  })

  it('зенковка: документ требует её всегда, отсутствие признака — не согласие', () => {
    expect(find(holed, 'hole.countersink_required')?.status).toBe('not_checkable')
    expect(find({ ...holed, countersink: false }, 'hole.countersink_required')?.status).toBe('fail')
    expect(find({ ...holed, countersink: true }, 'hole.countersink_required')?.status).toBe('pass')
  })
})

describe('изготовимость: вырезы и кромка', () => {
  it('вырез больше трети детали отклоняется', () => {
    const r = find(
      { width: 600, height: 1800, thickness: 8, cutouts: [{ x: 900, y: 100, radius: 10 }] },
      'cutout.max_size',
    )
    expect(r?.status).toBe('fail')
  })

  it('радиус в углу выреза меньше толщины отклоняется', () => {
    const r = find(
      { width: 600, height: 1800, thickness: 8, cutouts: [{ x: 100, y: 100, radius: 4 }] },
      'cutout.corner_radius',
    )
    expect(r?.status).toBe('fail')
  })

  it('кромка без обработки у закаляемой детали недопустима', () => {
    expect(find({ width: 600, height: 1800, thickness: 8, edgeTreatment: 'без обработки' }, 'edge.min_treatment')?.status).toBe('fail')
    expect(find({ width: 600, height: 1800, thickness: 8, edgeTreatment: 'Еврокромка' }, 'edge.min_treatment')?.status).toBe('pass')
  })
})

describe('вердикт', () => {
  it('нарушение даёт reject', () => {
    expect(verdictFor({ width: 50, height: 1800, thickness: 8, holes: [{ d: 10, n: 1 }] }).verdict).toBe('reject')
  })

  it('нехватка данных даёт unknown, не ok', () => {
    const v = verdictFor({ width: 600, height: 1800, thickness: 8, holes: [{ d: 10, n: 1 }] })
    expect(v.verdict).toBe('unknown')
    expect(v.failed).toHaveLength(0)
    expect(v.notCheckable.length).toBeGreaterThan(0)
  })

  it('полностью описанная деталь без отверстий даёт ok', () => {
    const v = verdictFor({
      width: 600, height: 1800, thickness: 8,
      cornerRadii: [2, 2, 2, 2], edgeTreatment: 'еврокромка',
    })
    expect(v.verdict).toBe('ok')
  })

  it('t = 7 мм — разрыв документа, вердикт не выдаётся', () => {
    expect(thicknessCovered(7)).toBe(false)
    const v = verdictFor({
      width: 600, height: 1800, thickness: 7,
      cornerRadii: [2, 2, 2, 2], edgeTreatment: 'еврокромка',
    })
    expect(v.verdict).toBe('unknown')
  })
})
