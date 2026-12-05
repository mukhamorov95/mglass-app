// Заявка на закалку: наши строки партии → ячейки бланка подрядчика.
//
// Мы заполняем только пять колонок. Площадь, цену за м², сумму, вес и итоги считают
// ЕГО формулы в бланке — мы их не дублируем и не переписываем:
//   B — ПРИМ. (номер заказа)      D — длина, мм      F — кол-во, шт.
//   C — номенклатура (его список) E — ширина, мм
//
// Чистая логика: ни Supabase, ни React.
import { nomenclatureFor } from './temperNomenclature'
import { excelSerialDate, type CellValue } from './xlsxCells'

/** Строки бланка: 7-я — первая, 52-я — последняя. */
export const FIRST_ROW = 7
export const LAST_ROW = 52
export const MAX_LINES = LAST_ROW - FIRST_ROW + 1   // 46

export type VedomostInput = {
  orderNo: string
  material: string | null
  thickness: number | null
  width: number | null
  height: number | null
  qty: number
}

export type VedomostLine = {
  orderNo: string
  nomenclature: string
  /** «Длина мм» в бланке — больший габарит. */
  length: number
  /** «Ширина мм» — меньший габарит. */
  width: number
  qty: number
  special: boolean
}

export type VedomostSkip = { orderNo: string; material: string | null; thickness: number | null; reason: string }

export type VedomostBuild = {
  lines: VedomostLine[]
  /** Не попали в заявку: причина названа по каждой строке, молча не теряем. */
  skipped: VedomostSkip[]
  /** Строк больше, чем 46 мест в бланке: столько не поместилось. */
  overflow: number
}

const num = (v: unknown): number | null => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null
}

/**
 * Склейка одинаковых строк. У подрядчика одна строка — один размер с количеством,
 * как и у нас; две наши строки одного заказа с тем же размером и номенклатурой он
 * ждёт одной строкой с суммарным количеством.
 */
export function buildVedomost(rows: readonly VedomostInput[]): VedomostBuild {
  const map = new Map<string, VedomostLine>()
  const skipped: VedomostSkip[] = []

  for (const r of rows) {
    const qty = num(r.qty)
    const w = num(r.width)
    const h = num(r.height)
    if (!qty) { skipped.push({ orderNo: r.orderNo, material: r.material, thickness: r.thickness, reason: 'нулевое количество' }); continue }
    if (!w || !h) { skipped.push({ orderNo: r.orderNo, material: r.material, thickness: r.thickness, reason: 'нет габаритов' }); continue }

    const nom = nomenclatureFor(r.material, r.thickness)
    if (!nom.ok) { skipped.push({ orderNo: r.orderNo, material: r.material, thickness: r.thickness, reason: nom.reason }); continue }

    // Длина — больший габарит: в бланке «Длина мм» идёт первой, и подрядчик кладёт
    // стекло в печь по длине. У нас ширина бывает больше высоты.
    const length = Math.max(w, h)
    const width = Math.min(w, h)

    const key = `${r.orderNo}|${nom.name}|${length}x${width}`
    const cur = map.get(key)
    if (cur) cur.qty += qty
    else map.set(key, { orderNo: r.orderNo, nomenclature: nom.name, length, width, qty, special: nom.special })
  }

  const all = [...map.values()].sort((a, b) =>
    a.orderNo.localeCompare(b.orderNo, 'ru') ||
    a.nomenclature.localeCompare(b.nomenclature, 'ru') ||
    b.length - a.length || b.width - a.width)

  return { lines: all.slice(0, MAX_LINES), skipped, overflow: Math.max(0, all.length - MAX_LINES) }
}

export type VedomostMeta = {
  /** № заявки: ставит человек. Пусто — оставляем поле пустым, свою серию не начинаем. */
  requestNo?: number | null
  /** Дата заявки, YYYY-MM-DD. */
  day: string
}

/** Карта «ячейка → значение» для патча бланка. */
export function vedomostCells(lines: readonly VedomostLine[], meta: VedomostMeta): Record<string, CellValue> {
  const cells: Record<string, CellValue> = {}

  cells.E3 = meta.requestNo != null && Number.isFinite(Number(meta.requestNo)) ? Number(meta.requestNo) : null
  cells.F3 = excelSerialDate(meta.day)

  for (let i = 0; i < MAX_LINES; i++) {
    const row = FIRST_ROW + i
    const l = lines[i]
    // Строки сверх наших чистим: в шаблоне остались данные прошлой заявки.
    cells[`B${row}`] = l ? l.orderNo : null
    cells[`C${row}`] = l ? l.nomenclature : null
    cells[`D${row}`] = l ? l.length : null   // «Длина мм» — больший габарит
    cells[`E${row}`] = l ? l.width : null
    cells[`F${row}`] = l ? l.qty : null
  }
  return cells
}

/** Имя файла для подрядчика: по номеру заявки, иначе по дате. */
export function vedomostFileName(meta: VedomostMeta): string {
  return meta.requestNo != null && Number.isFinite(Number(meta.requestNo))
    ? `Заявка на закалку № ${Number(meta.requestNo)}.xlsx`
    : `Заявка на закалку ${meta.day.split('-').reverse().join('.')}.xlsx`
}
