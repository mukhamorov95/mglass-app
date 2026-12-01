// Выписка ООО выгружается из банка в .xlsx (владелец 01.12.2026): файл приходит
// листом, а не 1С-обменом и не CSV. Переводим лист в CSV и отдаём тому же
// parseStatement — разбор, направление и ключ идемпотентности остаются одни.
//
// Главная тонкость — шапка в два этажа: «Контрагент» растянут на пять колонок,
// и «ИНН» стоит этажом ниже. Склеиваем этажи, иначе ИНН теряется, а без него
// оплату не привязать к клиенту — ровно то, зачем выписку и грузят.
import { MONEY_HEAD, toIsoDate } from './parseStatement'

type Cell = string | number | boolean | Date | null | undefined

const pad = (n: number) => String(n).padStart(2, '0')

export function cellText(c: Cell): string {
  if (c === null || c === undefined) return ''
  if (c instanceof Date) return `${pad(c.getDate())}.${pad(c.getMonth() + 1)}.${c.getFullYear()}`
  if (typeof c === 'number') return String(c)
  return String(c).trim()
}

const hasDate = (row: Cell[]) => row.some(c => toIsoDate(cellText(c)))
const low = (row: Cell[]) => row.map(c => cellText(c).toLowerCase())

function headerIndex(grid: Cell[][]): number {
  return grid.findIndex(r => {
    const c = low(r)
    return c.some(x => x.includes('дата')) && c.some(x => MONEY_HEAD.some(n => x.includes(n)))
  })
}

const csvCell = (s: string) => (/[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

export type GridResult = { ok: true; csv: string } | { ok: false; error: string }

export function statementCsvFromGrid(grid: Cell[][]): GridResult {
  const h = headerIndex(grid)
  if (h < 0) return { ok: false, error: 'В листе не нашлась строка с колонками «дата» и суммой — это выписка по счёту?' }

  // Второй этаж шапки — только если это не первая строка данных.
  const next = grid[h + 1] ?? []
  const merged = next.length > 0 && !hasDate(next)
  const head = grid[h].map((c, i) => cellText(c) || (merged ? cellText(next[i]) : ''))
  const body = grid.slice(h + (merged ? 2 : 1)).filter(hasDate)
  if (!body.length) return { ok: false, error: 'Под шапкой нет строк с датой — выписка пустая?' }

  const width = Math.max(head.length, ...body.map(r => r.length))
  const line = (row: Cell[]) => Array.from({ length: width }, (_, i) => csvCell(cellText(row[i]))).join(';')
  return { ok: true, csv: [head.map(csvCell).join(';'), ...body.map(line)].join('\n') }
}
