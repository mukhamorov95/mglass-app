import { describe, it, expect } from 'vitest'
import { similarPositions, similarText } from '@/lib/production/labelSimilar'

const g = (width: number, height: number, materialName = 'Прозрачное М1', thickness = 8) => ({ materialName, thickness, width, height })

describe('похожие позиции', () => {
  // Живой случай 05905: 739×2095, 729×2095, 712×2095 — одно стекло, разница 10 и 17 мм.
  it('соседние по ширине при одной высоте — похожи, сверять ширину', () => {
    const r = similarPositions([g(739, 2095), g(729, 2095), g(712, 2095)])
    expect(r[0]).toMatchObject({ positions: [2, 3], check: 'ширину' })
    expect(r[1]).toMatchObject({ positions: [1, 3], check: 'ширину' })
    expect(similarText(r[0])).toBe('Похожа на Поз.2, Поз.3 — сверь ширину')
  })

  it('разница больше порога — не похожи, лишнего предупреждения нет', () => {
    const r = similarPositions([g(739, 2095), g(400, 2095)])
    expect(r[0]).toBeNull()
    expect(r[1]).toBeNull()
  })

  it('другое стекло или другая толщина — не похожи: их различают по материалу', () => {
    expect(similarPositions([g(739, 2095), g(735, 2095, 'Осветлённое CrystalVision')])[0]).toBeNull()
    expect(similarPositions([g(739, 2095), g(735, 2095, 'Прозрачное М1', 6)])[0]).toBeNull()
  })

  it('полный дубль размера не опасен: это одно и то же изделие', () => {
    expect(similarPositions([g(739, 2095), g(739, 2095)])[0]).toBeNull()
  })

  it('различаются высотой — сверять высоту', () => {
    const r = similarPositions([g(700, 2095), g(700, 2070)])
    expect(r[0]).toMatchObject({ positions: [2], check: 'высоту' })
  })

  it('плывут оба габарита — сверять размер целиком', () => {
    const r = similarPositions([g(700, 2095), g(690, 2070)])
    expect(r[0]).toMatchObject({ check: 'размер' })
  })

  it('без габаритов подсказки нет, а не падение', () => {
    expect(similarPositions([{ materialName: 'М1', thickness: 8 }, g(700, 2095)])[0]).toBeNull()
  })

  it('номера позиций — для человека, с единицы', () => {
    const r = similarPositions([g(739, 2095), g(400, 400), g(735, 2095)])
    expect(r[0]).toMatchObject({ positions: [3] })
    expect(r[2]).toMatchObject({ positions: [1] })
  })

  it('без похожих — строки нет', () => {
    expect(similarText(null)).toBeNull()
  })
})
