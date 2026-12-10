import { expect, it } from 'vitest'
import type { B2BMaterial } from '@/lib/types'
import { matchDrawingMaterial } from '@/lib/b2b/matchDrawingMaterial'

it('resolves Crystal Vision independently of catalogue order and never substitutes Moru', () => {
  const mats = ['Мору Crystal Clear', 'Осветлённое CrystalVision'].map(name =>
    ({ name, thickness: 10, category: 'стекло' }) as B2BMaterial)
  expect(matchDrawingMaterial(mats, 10, 'Crystal Vision', false)).toBe(mats[1])
  expect(matchDrawingMaterial([mats[0]], 10, 'Crystal Vision', false)).toBeNull()
  expect(matchDrawingMaterial(mats, 10, mats[0].name, false)).toBe(mats[0])
})
