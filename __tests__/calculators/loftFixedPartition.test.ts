import { describe, it, expect } from 'vitest'
import { calcLoftFactory, type LoftFactoryInputs, type LoftRates } from '@/lib/loftFactoryCalculator'

// Стационарная перегородка по чертежу 0914-4 (Небесный бульвар, 03.12.2026):
// рама 40×20 — 2050×2624, стёкла 420/1150/420 × 2574 (Аквалайт 4 мм), штапик 15×15
// с двух сторон (одна грань приварная, вторая на бонках), 28 отверстий штапика к раме
// и 11 отверстий крепления к стене/полу (их владелец не считает: 03.12.2026
// лофт продаётся каркасом — стекло отдельной позицией, крепёж к стене не наш).
//
// До 03.12.2026 модель строила раму 40×20 ВОКРУГ КАЖДОЙ секции и делила проём поровну:
// на этом изделии выходило 28,7 пог.м трубы вместо 9,35 и стёкла 608 мм вместо 420/1150.
// Эти тесты держат геометрию на чертеже.

const rates: LoftRates = {
  profile_40x20: 80, profile_shtapik: 40, bonka: 13, seal: 70,
  consumables_m: 45, weld_m2: 1500, paint_oven: 8000,
}

const drawing: LoftFactoryInputs = {
  widthMm: 2050, heightMm: 2624,
  construction: 'fixed', doors: 0, fixedParts: 3, rows: 1,
  paneWidthsMm: [420, 1150, 420], bonkaPointsOverride: 28,
  handle: 'corner', softClose: false,
}

describe('стационарная перегородка 0914-4', () => {
  it('рама 40×20 = периметр проёма, а не рама вокруг каждой секции', () => {
    const r = calcLoftFactory(drawing, rates)!
    expect(r.profileM).toBe(9.35)   // 2×(2050+2624) мм
  })

  it('стойки 40×20 появляются, только если их действительно варят', () => {
    const withPosts = calcLoftFactory({ ...drawing, mullions: true }, rates)!
    expect(withPosts.profileM).toBeGreaterThan(9.35)
    expect(withPosts.spec).toContain('стойками')
  })

  it('стёкла — из деталировки, а не поровну по проёму', () => {
    const r = calcLoftFactory(drawing, rates)!
    expect(r.glassPanes).toEqual([
      { widthMm: 420, heightMm: 2574, qty: 2 },
      { widthMm: 1150, heightMm: 2574, qty: 1 },
    ])
    expect(r.glassCount).toBe(3)
  })

  it('высота стекла выводится из проёма и совпадает с чертежом', () => {
    // 2624 − 2×40 (рама) + 2×15 (запуск за штапик) = 2574
    const r = calcLoftFactory({ ...drawing, paneWidthsMm: undefined }, rates)!
    expect(r.glassPanes[0].heightMm).toBe(2574)
  })

  it('штапик считается сеткой: стык соседних стёкол не засчитывается дважды', () => {
    const r = calcLoftFactory(drawing, rates)!
    // По чертежу контур 2010×2584 + 2 вертикали 2584, с двух сторон ≈ 28,7 пог.м
    expect(r.shtapikM).toBeGreaterThan(28)
    expect(r.shtapikM).toBeLessThan(29)
    // Периметр каждого стекла по отдельности дал бы ≈ 38,8 — вот этого быть не должно
    const perPane = 2 * (2 * 2 * (0.42 + 2.574) + 2 * (1.15 + 2.574))   // ≈ 38,8
    expect(r.shtapikM).toBeLessThan(perPane)
  })

  it('отверстия берутся из деталировки, когда она есть', () => {
    const r = calcLoftFactory(drawing, rates)!
    expect(r.bonkaPoints).toBe(28)
  })

  it('без деталировки отверстия считаются по шагу из справочника', () => {
    const auto = calcLoftFactory({ ...drawing, bonkaPointsOverride: undefined }, rates)!
    expect(auto.bonkaPoints).toBeGreaterThan(0)
    const wider = calcLoftFactory({ ...drawing, bonkaPointsOverride: undefined }, { ...rates, bonka_step_mm: 500 })!
    expect(wider.bonkaPoints).toBeLessThan(auto.bonkaPoints)
  })

  it('в себестоимости каркаса нет ни стекла, ни закалки, ни кромки, ни крепления к стене', () => {
    // Ставки стекла и анкера в справочнике не действуют: лофт их не считает вовсе.
    const r = calcLoftFactory(drawing, rates)!
    const withGlassRates = calcLoftFactory(drawing, {
      ...rates, glass_edge_m: 150, anchor_point: 200, glazing_m2: 500, glass_waste_pct: 10,
    })!
    expect(withGlassRates.totalCost).toBe(r.totalCost)
    const names = r.costLines.map(l => l.name).join(' | ')
    for (const forbidden of ['Аквалайт', 'Закалка', 'Полировка', 'Остекление', 'Крепление']) {
      expect(names).not.toContain(forbidden)
    }
    expect(r.missing).toEqual([])
  })

  it('площадь стекла остаётся чистой подсказкой для отдельной позиции', () => {
    const r = calcLoftFactory(drawing, rates)!
    expect(r.glassAreaM2).toBeCloseTo((2 * 0.42 + 1.15) * 2.574, 2)
  })
})

describe('створчатые конструкции не задеты', () => {
  const swing: LoftFactoryInputs = { ...drawing, construction: 'swing', doors: 2, fixedParts: 0, paneWidthsMm: undefined, bonkaPointsOverride: undefined }

  it('у распашной створка — настоящая рама, металла больше периметра проёма', () => {
    const r = calcLoftFactory(swing, rates)!
    expect(r.profileM).toBeGreaterThan(9.35)
    expect(r.spec).toContain('распашная')
  })

  it('у створок стёкла в своих рамах — штапик по периметру каждого', () => {
    const r = calcLoftFactory({ ...swing, rows: 1 }, rates)!
    expect(r.shtapikM).toBeGreaterThan(0)
    expect(r.glassCount).toBe(2)
  })
})
