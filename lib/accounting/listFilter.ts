// Фильтры списков бухгалтерии (пожелание Алёны 09.12.2026: «приходится крутить всю ленту»).
// Один набор на все вкладки раздела: сумма, контрагент/номер, статус документа, дата документа.
//
// Правило неизвестного: если фильтр по сумме или дате задан, а у строки этого поля нет,
// строка не «не подходит» — про неё фильтр ничего не знает. Такие считаются отдельно,
// и экран пишет, сколько их скрыто, чтобы оплата не потерялась молча.

export type Filters = {
  q: string      // контрагент, номер документа, назначение
  min: string    // сумма от
  max: string    // сумма до
  status: string // ключ статуса конкретного списка; '' — любой
  from: string   // дата документа с (YYYY-MM-DD)
  to: string     // дата документа по
}

export const EMPTY_FILTERS: Filters = { q: '', min: '', max: '', status: '', from: '', to: '' }

export const filtersActive = (f: Filters) =>
  !!(f.q.trim() || f.min.trim() || f.max.trim() || f.status || f.from || f.to)

export type FilterRow = {
  text?: (string | number | null | undefined)[]
  amount?: number | null
  status?: string | null
  date?: string | null
}

const norm = (s: string) => s.toLowerCase().replace(/[\s ]+/g, ' ').trim()

// «1 200,50», «1200.5», «1 200 ₽» — всё число. Пусто или мусор — фильтр не задан.
export function parseAmount(s: string): number | null {
  const cleaned = s.replace(/[\s ₽]/g, '').replace(',', '.')
  if (!cleaned) return null
  const v = Number(cleaned)
  return Number.isFinite(v) ? v : null
}

const day = (v: string | null | undefined) => (v ? String(v).slice(0, 10) : null)

export type Match = 'yes' | 'no' | 'unknown'

export function matchRow(row: FilterRow, f: Filters): Match {
  const q = norm(f.q)
  if (q) {
    const hay = norm((row.text ?? []).filter(v => v != null && v !== '').join(' '))
    // Слова по отдельности: «шовер 5858» находит и по клиенту, и по номеру.
    if (!q.split(' ').every(w => hay.includes(w))) return 'no'
  }

  if (f.status) {
    if (row.status === undefined) return 'unknown'
    if ((row.status ?? '') !== f.status) return 'no'
  }

  const min = parseAmount(f.min)
  const max = parseAmount(f.max)
  if (min != null || max != null) {
    if (row.amount == null) return 'unknown'
    const a = Math.abs(row.amount)
    if (min != null && a < min - 0.5) return 'no'
    if (max != null && a > max + 0.5) return 'no'
  }

  if (f.from || f.to) {
    const d = day(row.date)
    if (!d) return 'unknown'
    if (f.from && d < f.from) return 'no'
    if (f.to && d > f.to) return 'no'
  }

  return 'yes'
}

// Отобранные строки и сколько скрыто из-за неизвестного поля (сумма/дата/статус).
export function applyFilters<T>(rows: T[], f: Filters, pick: (r: T) => FilterRow): { rows: T[]; unknown: number } {
  if (!filtersActive(f)) return { rows, unknown: 0 }
  const out: T[] = []
  let unknown = 0
  for (const r of rows) {
    const m = matchRow(pick(r), f)
    if (m === 'yes') out.push(r)
    else if (m === 'unknown') unknown++
  }
  return { rows: out, unknown }
}
