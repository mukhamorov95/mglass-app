import { describe, it, expect } from 'vitest'
import { libraryGaps, librarySummary } from '@/lib/configurator/libraryCompleteness'
import type { LibraryItem } from '@/lib/configurator/kit'

const piece = (over: Partial<LibraryItem> = {}): LibraryItem =>
  ({ id: 'it-1', name: 'Петля стена-стекло', role: 'hinge-wall', prices: { chrome: 4780 }, ...over } as LibraryItem)

const bar = (over: Partial<LibraryItem> = {}): LibraryItem =>
  ({ id: 'it-b', name: 'Уплотнитель магнитный', role: 'seal-magnet',
     stocks: [{ len: 2200, prices: { chrome: 900 } }], ...over } as LibraryItem)

describe('полнота библиотеки душевых (Д6)', () => {
  it('штучная позиция с ценой по продаваемому цвету — не пробел', () => {
    expect(libraryGaps([piece()])).toEqual([])
  })

  it('нет цен вовсе — назван отдельно от «нет цены по цвету»', () => {
    expect(libraryGaps([piece({ prices: undefined })])[0].what).toBe('нет цен вовсе')
  })

  it('ноль и отрицательная цена — это не цена', () => {
    expect(libraryGaps([piece({ prices: { chrome: 0 } })])).toHaveLength(1)
    expect(libraryGaps([piece({ prices: { chrome: -5 } })])).toHaveLength(1)
  })

  it('цена есть в другом цвете, а в продаваемом нет — пробел', () => {
    const gaps = libraryGaps([piece({ prices: { black: 5200 } })])
    expect(gaps[0].what).toBe('нет цены (chrome)')
  })

  it('погонная позиция полна, когда есть хотя бы один хлыст с длиной и ценой', () => {
    expect(libraryGaps([bar()])).toEqual([])
    expect(libraryGaps([bar({ stocks: [{ len: 0, prices: { chrome: 900 } }] })])).toHaveLength(1)
    expect(libraryGaps([bar({ stocks: [{ len: 2200, prices: {} }] })])).toHaveLength(1)
  })

  it('несколько хлыстов: достаточно одного годного', () => {
    const items = [bar({ stocks: [{ len: 3000, prices: {} }, { len: 2200, prices: { chrome: 900 } }] })]
    expect(libraryGaps(items)).toEqual([])
  })

  it('список продаваемых цветов задаётся вызывающим', () => {
    expect(libraryGaps([piece()], ['chrome', 'black'])).toHaveLength(1)
    expect(libraryGaps([piece({ prices: { chrome: 1, black: 2 } })], ['chrome', 'black'])).toEqual([])
  })

  it('сводка отличает пустую библиотеку от полной', () => {
    expect(librarySummary([], [])).toBe('библиотека пуста')
    expect(librarySummary([piece()], [])).toBe('1 позиций, все с ценой')
    const items = [piece({ prices: undefined }), piece({ id: 'it-2' })]
    expect(librarySummary(items, libraryGaps(items))).toBe('1 без цены из 2')
  })

  it('одна позиция с двумя пробелами считается одной позицией без цены', () => {
    const items = [piece({ prices: {} })]
    const gaps = libraryGaps(items, ['chrome', 'black'])
    expect(gaps).toHaveLength(2)
    expect(librarySummary(items, gaps)).toBe('1 без цены из 1')
  })
})
