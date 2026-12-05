// Похожие позиции одного заказа — то, из-за чего наклейку клеят не на тот лист.
//
// Разбор 05.12.2026 на заказе 05905: Поз.1 — 739×2095, Поз.2 — 729×2095, Поз.3 — 712×2095,
// материал и толщина у всех одинаковые. Разница 10 и 17 мм: на глаз не отличить ни стёкла,
// ни наклейки. Ошибка вылезает у клиента, а не в цеху.
//
// Поэтому наклейка должна сама сказать: «похожа на Поз.2 и Поз.3 — сверь ширину».
// Чистая логика: ни Supabase, ни React.

export type SimilarItem = {
  materialName?: string
  category?: string
  thickness?: number
  width?: number
  height?: number
}

/** Насколько близки габариты, чтобы человек не различил их на глаз. */
export const SIMILAR_MM = 60

export type SimilarHint = {
  /** Номера позиций для человека (1-based), на которые эта похожа. */
  positions: number[]
  /** По какому габариту сверяться: тот, который и различает. */
  check: 'ширину' | 'высоту' | 'размер'
}

const num = (v: unknown): number | null => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

const sameGlass = (a: SimilarItem, b: SimilarItem) =>
  (a.materialName ?? '').trim().toLowerCase() === (b.materialName ?? '').trim().toLowerCase() &&
  Number(a.thickness ?? 0) === Number(b.thickness ?? 0)

/**
 * Для каждой позиции — список похожих на неё.
 *
 * Похожи, когда то же стекло той же толщины и габариты различаются мало: либо один
 * размер совпадает, а второй отличается меньше чем на 60 мм, либо оба отличаются мало.
 * Одинаковые целиком позиции (полный дубль размера) НЕ считаем похожими: перепутать их
 * между собой не страшно — это одно и то же изделие.
 */
export function similarPositions(items: readonly SimilarItem[]): (SimilarHint | null)[] {
  return items.map((it, i) => {
    const w = num(it.width)
    const h = num(it.height)
    if (!w || !h) return null

    const hits: number[] = []
    let byWidth = false
    let byHeight = false

    items.forEach((other, j) => {
      if (i === j) return
      if (!sameGlass(it, other)) return
      const ow = num(other.width)
      const oh = num(other.height)
      if (!ow || !oh) return

      const dw = Math.abs(w - ow)
      const dh = Math.abs(h - oh)
      if (dw === 0 && dh === 0) return            // полный дубль — не опасно
      if (dw > SIMILAR_MM || dh > SIMILAR_MM) return

      hits.push(j + 1)
      if (dw > 0) byWidth = true
      if (dh > 0) byHeight = true
    })

    if (hits.length === 0) return null
    return {
      positions: hits.sort((a, b) => a - b),
      check: byWidth && byHeight ? 'размер' : byWidth ? 'ширину' : 'высоту',
    }
  })
}

/** Строка для наклейки: «⚠ Похожа на Поз.2, Поз.3 — сверь ширину». */
export function similarText(hint: SimilarHint | null): string | null {
  if (!hint) return null
  const list = hint.positions.map(p => `Поз.${p}`).join(', ')
  return `Похожа на ${list} — сверь ${hint.check}`
}
