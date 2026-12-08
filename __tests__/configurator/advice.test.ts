import { describe, it, expect } from 'vitest'
import { showerAdvice, heaviestDoorKg } from '@/lib/configurator/advice'

// FDP-232: две петли держат 35 кг. Стекло 8 мм ≈ 20 кг/м².
const base = { thickness: 8, kgPer2: 35, height: 2200, fixedWidths: [392, 392] }
const kinds = (a: ReturnType<typeof showerAdvice>) => a.map(x => x.kind)

describe('подсказки конфигуратора', () => {
  it('дверь 0245 (623 × 2172, ≈27,6 кг) — двух петель хватает', () => {
    const doors = [{ w: 623, h: 2172 }]
    expect(heaviestDoorKg(doors, 8)).toBeCloseTo(27.6, 1)
    expect(kinds(showerAdvice({ ...base, doors, hingesPerDoor: 2, swingDoorWidths: [623] }))).toEqual(['hinge-ok'])
  })

  it('≈31 кг (89 % паспорта) — советуем третью петлю с кнопкой', () => {
    const a = showerAdvice({ ...base, doors: [{ w: 673, h: 2272 }], hingesPerDoor: 2, height: 2300, swingDoorWidths: [673] })
    const h = a.find(x => x.kind === 'hinge-advised')!
    expect(h.action).toEqual({ hingesPerDoor: 3, label: 'Добавить третью петлю' })
    expect(kinds(a)).toContain('long-seal')
  })

  it('тяжелее паспорта — третья петля обязательна, без кнопки', () => {
    const a = showerAdvice({ ...base, doors: [{ w: 800, h: 2300 }], hingesPerDoor: 3, swingDoorWidths: [800] })
    expect(a[0].kind).toBe('hinge-required')
    expect(a[0].action).toBeUndefined()
  })

  it('лёгкая дверь с тремя петлями — можно вернуть две', () => {
    const a = showerAdvice({ ...base, doors: [{ w: 600, h: 1900 }], hingesPerDoor: 3, swingDoorWidths: [600] })
    expect(a[0].kind).toBe('hinge-extra')
    expect(a[0].action?.hingesPerDoor).toBe(2)
  })

  it('без паспорта петли — про петли молчим; габаритные правила работают', () => {
    const a = showerAdvice({ ...base, kgPer2: null, doors: [{ w: 900, h: 1900 }], hingesPerDoor: 2, height: 1900, fixedWidths: [150], swingDoorWidths: [900] })
    expect(kinds(a)).toEqual(['door-wide', 'fixed-narrow', 'low-height'])
  })
})
