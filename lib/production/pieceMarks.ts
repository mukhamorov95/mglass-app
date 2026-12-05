// Л1–Л4 — отметка этапа по физическим листам. Чистая логика: ни Supabase, ни React.
//
// Единица учёта — лист, а не позиция. Позиция 05905/12 — это 39 листов, и «упаковано 20»
// должно быть записываемым состоянием.

export type PieceMark = { piece: number }

export type StageCount = {
  total: number
  done: number
  left: number
  /** Этап пройден целиком. */
  full: boolean
  /** Пройден частично — то состояние, которого раньше не существовало. */
  partial: boolean
}

export function countStage(total: number, done: number): StageCount {
  const t = Math.max(1, Math.trunc(total) || 1)
  const d = Math.min(t, Math.max(0, Math.trunc(done) || 0))
  return { total: t, done: d, left: t - d, full: d >= t, partial: d > 0 && d < t }
}

/** «20 из 39 · осталось 19» — то, что человек читает на экране и слышит после скана. */
export function stageCountText(c: StageCount): string {
  if (c.total === 1) return c.full ? 'готово' : 'не отмечено'
  if (c.full) return `${c.total} из ${c.total} · готово`
  if (c.done === 0) return `0 из ${c.total}`
  return `${c.done} из ${c.total} · осталось ${c.left}`
}

/**
 * Номера листов, которые ещё не отмечены на этапе, по возрастанию.
 * Берём именно свободные, а не «следующие по счёту»: лист 3 мог быть отмечен сканом,
 * а 1 и 2 — нет, и ручной ввод не должен ломаться об уже занятый номер.
 */
export function freePieces(total: number, taken: readonly number[]): number[] {
  const t = Math.max(1, Math.trunc(total) || 1)
  const busy = new Set(taken)
  const out: number[] = []
  for (let p = 1; p <= t; p++) if (!busy.has(p)) out.push(p)
  return out
}

/**
 * Какие листы отметить по запросу.
 * - `piece` задан (скан наклейки с номером листа) — ровно он, если ещё свободен;
 * - `piece` не задан (старая наклейка `MG-5905-12` или ручной ввод) — первые N свободных.
 *
 * `requested` больше, чем свободно, — не ошибка вызова, а ошибка человека: берём сколько
 * есть и возвращаем `clamped`, чтобы экран сказал «отметил 5, а не 10 — больше не осталось».
 */
export function resolvePieces(
  opts: { total: number; taken: readonly number[]; piece?: number | null; count?: number | null },
): { pieces: number[]; clamped: boolean; alreadyDone: boolean } {
  const free = freePieces(opts.total, opts.taken)

  if (opts.piece != null) {
    const p = Math.trunc(opts.piece)
    if (p < 1 || p > Math.max(1, Math.trunc(opts.total) || 1)) {
      return { pieces: [], clamped: false, alreadyDone: false }
    }
    if (!free.includes(p)) return { pieces: [], clamped: false, alreadyDone: true }
    return { pieces: [p], clamped: false, alreadyDone: false }
  }

  const want = Math.max(1, Math.trunc(opts.count ?? 1) || 1)
  if (free.length === 0) return { pieces: [], clamped: false, alreadyDone: true }
  return { pieces: free.slice(0, want), clamped: want > free.length, alreadyDone: false }
}

/**
 * Какие листы погасить при откате на N штук: последние отмеченные, от старших номеров.
 * Откат «минус 6» после «плюс 20» должен вернуть ровно к 14, а не оставить дыры в середине.
 */
export function piecesToUndo(taken: readonly number[], count: number): number[] {
  const want = Math.max(1, Math.trunc(count) || 1)
  return [...taken].sort((a, b) => b - a).slice(0, want)
}
