// Л6 — брак по листу. Чистая логика: ни Supabase, ни React.
//
// Было: разбился один лист из 39 — переоткрывался маршрут ВСЕЙ позиции, и 39 листов
// числились «делаются заново». Цех видел работу, которой нет, а срок заказа считался
// по ней же.
//
// Стало: разбитый лист выбывает, а в позицию добавляется лист-замена со своим номером
// (40-й при 39 исходных). Отметки разбитого листа не гасятся — он правда был отрезан и
// отполирован, это выработка человека и расход стекла. Меняется знаменатель: этап, который
// был «39 из 39», становится «39 из 40» и сам возвращается в очередь — ровно на один лист.

export type StageTask = {
  id: number
  stage_key: string
  sequence_order: number
  /** Листов в позиции. NULL у строк старше Л1 — такую позицию по листам не ведут. */
  pieces_total: number | null
  pieces_done: number
}

export type ReplacementPlan = {
  /** Сколько листов пошло заново. */
  sheets: number
  /** Новый знаменатель у каждого этапа позиции. */
  total: number
  /** Номера листов-замен: по ним печатают наклейки. */
  pieces: number[]
  /** Этапы, которые были пройдены целиком и перестали быть пройденными. */
  reopened: StageTask[]
  /** Позицию по листам не ведут — звать нужно старую переделку, на всю позицию. */
  unsupported: boolean
}

/**
 * План замены разбитых листов.
 *
 * `unsupported` — не ошибка, а развилка: у позиций, заведённых до учёта по листам,
 * знаменателя нет, и единственный честный ход — прежняя переделка всей позиции.
 */
export function replacementPlan(tasks: readonly StageTask[], sheets: number): ReplacementPlan {
  const n = Math.max(0, Math.trunc(sheets) || 0)
  const known = tasks.filter(t => t.pieces_total != null)
  if (n === 0 || known.length === 0) {
    return { sheets: n, total: 0, pieces: [], reopened: [], unsupported: known.length === 0 }
  }

  // Знаменатель у этапов одной позиции общий; берём наибольший — он и есть число листов.
  const total = Math.max(...known.map(t => t.pieces_total ?? 1))
  const next = total + n

  return {
    sheets: n,
    total: next,
    pieces: Array.from({ length: n }, (_, i) => total + i + 1),
    // Этап «39 из 39» становится «39 из 40»: он больше не пройден и вернётся в очередь.
    // Этап, где и так было меньше, своего состояния не меняет — он и был открыт.
    reopened: known.filter(t => t.pieces_done >= (t.pieces_total ?? 1)).sort((a, b) => a.sequence_order - b.sequence_order),
    unsupported: false,
  }
}

/** «1 лист из 39 пошёл заново, это лист № 40» — то, что человек читает и видит в журнале. */
export function replacementText(plan: ReplacementPlan, was: number): string | null {
  if (plan.unsupported || plan.sheets === 0) return null
  const sheetWord = plan.sheets === 1 ? 'лист' : 'листа/листов'
  const nums = plan.pieces.join(', ')
  return `${plan.sheets} ${sheetWord} из ${was} пошёл заново — № ${nums}`
}

/** Номера листов, на которые ещё не печатали наклейку: всё сверх исходного количества позиции. */
export function replacementPieces(quantity: number, piecesTotal: number | null): number[] {
  const q = Math.max(1, Math.trunc(quantity) || 1)
  const t = Math.max(q, Math.trunc(piecesTotal ?? q) || q)
  return Array.from({ length: t - q }, (_, i) => q + i + 1)
}
