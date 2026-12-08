import { describe, it, expect } from 'vitest'
import { parseKpConfig, kpConfigLabel } from '@/lib/kp/configurator'

// Конфигурация из КП приходит и с публичной страницы — разбор только известных полей.
describe('конфигурация душевой в КП по ссылке', () => {
  it('М4 из КП 0245 разбирается как есть', () => {
    const c = parseKpConfig({ model: 'М4', dims: { width: 1450, height: 2200, doorWidth: 650 }, finishId: 'black', hingesPerDoor: 3 })
    expect(c).toEqual({ model: 'М4', dims: { width: 1450, height: 2200, doorWidth: 650 }, finishId: 'black', hingesPerDoor: 3 })
    expect(kpConfigLabel(c!)).toBe('М4 · 1450 × 2200 · дверь 650 · 3 петли')
  })

  it('чужая модель, мусор и лишние поля отбрасываются', () => {
    expect(parseKpConfig({ model: 'X1', dims: { width: 1000, height: 2000 } })).toBeNull()
    expect(parseKpConfig({ model: 'М4', dims: { width: 'abc', height: 2000 } })).toBeNull()
    const c = parseKpConfig({ model: 'М7', dims: { width: 1469, height: 2200, width2: 916, evil: 1 }, variant: { mount: 'hack' }, cost: 1, hingesPerDoor: 9 })
    expect(c).toEqual({ model: 'М7', dims: { width: 1469, height: 2200, width2: 916 } })
  })
})
