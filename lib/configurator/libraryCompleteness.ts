// Д6 (docs/intake/INTAKE_ROUTE.md): позиция библиотеки без цены по продаваемому цвету —
// это занижение себестоимости, которое выглядит как цена.
//
// Так уже один раз случилось: плоская ставка на фурнитуру занижала себестоимость на
// 20–99 %, и из-за этого /calculator/shower убрали из доступа. Цену считает код, но код
// может сложить только то, у чего цена есть; молча пропущенная позиция даёт меньшее
// число, а не ошибку.
//
// Замер 02.12.2026: обе библиотеки (budget, premium) по 41 позиции, цена по хрому есть
// у каждой — библиотека полна. Эта проверка нужна, чтобы так и осталось: она называет
// пробел на экране владельца, где позиции и заводят, а не через месяц в просчёте.

import type { LibraryItem } from '@/lib/configurator/kit'

/** Цвета, которые мы продаём: цена нужна по каждому из них. */
export const SOLD_FINISHES = ['chrome'] as const

export type LibraryGap = {
  id: string
  name: string
  role: string
  /** Чего не хватает: цвет без цены или хлыст без длины/цены. */
  what: string
}

const positive = (v: unknown): boolean => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0
}

/**
 * Пробелы библиотеки. Пустой массив — все позиции имеют цену по каждому продаваемому цвету.
 *
 * Погонная позиция (хлысты) полна, когда есть хотя бы один хлыст с длиной и ценой: разные
 * длины — это разные артикулы, и наличие одного хлыста уже позволяет посчитать метраж.
 */
export function libraryGaps(
  items: LibraryItem[] | null | undefined,
  finishes: readonly string[] = SOLD_FINISHES,
): LibraryGap[] {
  const gaps: LibraryGap[] = []
  for (const it of items ?? []) {
    const base = { id: it.id, name: it.name, role: String(it.role) }
    const stocks = Array.isArray(it.stocks) ? it.stocks : []
    if (stocks.length > 0) {
      for (const f of finishes) {
        const ok = stocks.some(s => positive(s?.len) && positive(s?.prices?.[f]))
        if (!ok) gaps.push({ ...base, what: `нет хлыста с длиной и ценой (${f})` })
      }
      continue
    }
    const prices = it.prices
    if (!prices || typeof prices !== 'object') {
      gaps.push({ ...base, what: 'нет цен вовсе' })
      continue
    }
    for (const f of finishes) {
      if (!positive(prices[f])) gaps.push({ ...base, what: `нет цены (${f})` })
    }
  }
  return gaps
}

/** Короткая сводка для экрана: «41 позиция, все с ценой» либо «3 без цены из 41». */
export function librarySummary(items: LibraryItem[] | null | undefined, gaps: LibraryGap[]): string {
  const n = (items ?? []).length
  if (n === 0) return 'библиотека пуста'
  const bad = new Set(gaps.map(g => g.id)).size
  return bad === 0 ? `${n} позиций, все с ценой` : `${bad} без цены из ${n}`
}
