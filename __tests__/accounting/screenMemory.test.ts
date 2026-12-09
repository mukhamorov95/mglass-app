import { describe, it, expect } from 'vitest'
import { safeTab, safeUnit, safeMonth } from '@/lib/accounting/screenMemory'

describe('память экрана бухгалтерии (У5)', () => {
  it('вкладка возвращается, если она ещё существует', () => {
    expect(safeTab('taxes')).toBe('taxes')
  })

  it('исчезнувшая или чужая вкладка не открывает пустой экран', () => {
    expect(safeTab('вкладки-такой-нет')).toBe('queue')
    expect(safeTab(null)).toBe('queue')
    expect(safeTab(undefined, 'requests')).toBe('requests')
  })

  it('юнит помнится, мусор — нет', () => {
    expect(safeUnit('ooo')).toBe('ooo')
    expect(safeUnit('ип')).toBe('ip')
  })

  it('месяц из памяти берётся, пока он не в будущем', () => {
    expect(safeMonth('2026-11', '2026-12')).toBe('2026-11')
    expect(safeMonth('2027-01', '2026-12')).toBe('2026-12')
  })

  it('месяц старше года — это не «сейчас», открываем текущий', () => {
    expect(safeMonth('2025-11', '2026-12')).toBe('2026-12')
    expect(safeMonth('2025-12', '2026-12')).toBe('2025-12')
  })

  it('испорченное значение не ломает шапку', () => {
    expect(safeMonth('декабрь', '2026-12')).toBe('2026-12')
    expect(safeMonth('2026-13', '2026-12')).toBe('2026-12')
    expect(safeMonth('2026-11', 'мусор')).toBe('мусор')
  })
})
