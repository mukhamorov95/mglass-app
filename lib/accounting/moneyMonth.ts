// «Не вижу ДДС»: экран движения денег показывал только выбранное юрлицо и молчал о том,
// что в выбранном месяце просто нет выписки. Пустой декабрь читался как «денег не было».
//
// Здесь считаются обе стороны сразу — ИП и ООО, — и отдельно говорится, чего мы не знаем:
// месяц без единой операции и месяц, до которого выписка не доехала, — разные вещи.

export type MonthEntry = { unit: string; kind: string; amount: number | string }

export type UnitMoney = { unit: 'ip' | 'ooo'; income: number; outcome: number; diff: number; rows: number }

const num = (v: number | string) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

export function unitMoney(entries: MonthEntry[], unit: 'ip' | 'ooo'): UnitMoney {
  let income = 0
  let outcome = 0
  let rows = 0
  for (const e of entries) {
    if (e.unit !== unit) continue
    rows += 1
    if (e.kind === 'in') income += num(e.amount)
    else outcome += num(e.amount)
  }
  return { unit, income, outcome, diff: income - outcome, rows }
}

export const monthMoney = (entries: MonthEntry[]): UnitMoney[] =>
  [unitMoney(entries, 'ip'), unitMoney(entries, 'ooo')]

/**
 * Почему в месяце пусто. Выписка, доехавшая только до 1-го числа, — это «мы ещё не знаем»,
 * а не «денег не было»: на экране это должно быть написано словами.
 */
export function emptyReason(
  money: UnitMoney, lastStatementDate: string | null | undefined, month: string,
): string | null {
  if (money.rows > 0) return null
  if (!lastStatementDate) return 'выписки по этому счёту ещё не загружали'
  if (lastStatementDate.slice(0, 7) < month) {
    return `выписка загружена по ${ddmmyyyy(lastStatementDate)} — за этот месяц её ещё нет`
  }
  return 'за месяц нет ни одной операции'
}

/** Выписка доехала до середины месяца: итог неполон, и молчать об этом нельзя. */
export function partialNote(
  money: UnitMoney, lastStatementDate: string | null | undefined, month: string,
): string | null {
  if (money.rows === 0 || !lastStatementDate) return null
  if (lastStatementDate.slice(0, 7) !== month) return null
  const day = Number(lastStatementDate.slice(8, 10))
  const daysInMonth = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()
  if (day >= daysInMonth) return null
  return `выписка в базе по ${ddmmyyyy(lastStatementDate)} — месяц ещё не весь`
}

export const ddmmyyyy = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`
