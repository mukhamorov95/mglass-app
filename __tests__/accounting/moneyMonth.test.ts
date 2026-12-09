import { describe, it, expect } from 'vitest'
import { unitMoney, monthMoney, emptyReason, partialNote, type MonthEntry } from '@/lib/accounting/moneyMonth'

const e = (unit: string, kind: string, amount: number | string): MonthEntry => ({ unit, kind, amount })

describe('движение денег за месяц по юрлицам', () => {
  const rows = [e('ooo', 'in', 100), e('ooo', 'out', 30), e('ip', 'in', 50), e('ip', 'out', '20.5')]

  it('каждое юрлицо считается отдельно', () => {
    expect(unitMoney(rows, 'ooo')).toEqual({ unit: 'ooo', income: 100, outcome: 30, diff: 70, rows: 2 })
    expect(unitMoney(rows, 'ip')).toEqual({ unit: 'ip', income: 50, outcome: 20.5, diff: 29.5, rows: 2 })
  })

  it('обе стороны видны сразу', () => {
    expect(monthMoney(rows).map(m => m.unit)).toEqual(['ip', 'ooo'])
  })

  it('испорченная сумма не превращает итог в NaN', () => {
    expect(unitMoney([e('ooo', 'in', 'десять')], 'ooo').income).toBe(0)
  })
})

describe('почему пусто — это не «денег не было»', () => {
  const empty = { unit: 'ooo' as const, income: 0, outcome: 0, diff: 0, rows: 0 }

  it('выписки не было ни разу', () => {
    expect(emptyReason(empty, null, '2026-12')).toBe('выписки по этому счёту ещё не загружали')
  })

  it('выписка кончается раньше месяца', () => {
    expect(emptyReason(empty, '2026-11-30', '2026-12')).toBe('выписка загружена по 30.11.2026 — за этот месяц её ещё нет')
  })

  it('выписка есть, операций нет — так и говорим', () => {
    expect(emptyReason(empty, '2026-12-31', '2026-12')).toBe('за месяц нет ни одной операции')
  })

  it('где операции есть, причину не выдумываем', () => {
    expect(emptyReason({ ...empty, rows: 3 }, null, '2026-12')).toBeNull()
  })
})

describe('месяц ещё не весь', () => {
  const some = { unit: 'ooo' as const, income: 10, outcome: 0, diff: 10, rows: 1 }

  it('выписка доехала до 1 декабря — итог неполон, и это написано', () => {
    expect(partialNote(some, '2026-12-01', '2026-12')).toBe('выписка в базе по 01.12.2026 — месяц ещё не весь')
  })

  it('выписка до конца месяца — оговорки нет', () => {
    expect(partialNote(some, '2026-11-30', '2026-11')).toBeNull()
    expect(partialNote(some, '2026-12-31', '2026-12')).toBeNull()
  })

  it('чужой месяц в оговорку не лезет', () => {
    expect(partialNote(some, '2026-11-15', '2026-12')).toBeNull()
  })
})
