// Контракт между продажником и сметчиком (этап С1, docs/b2b/SALES_AGENTS_ROUTE.md).
//
// Продажник собирает `QuoteSpec` — что именно просит клиент. Сметчик отвечает
// `QuoteResult` — смету, вопрос или отказ. Граница между ними намеренно сделана типом,
// а не договорённостью: так два куска нельзя тихо рассогласовать.
//
// Цену в этом файле никто не считает и считать не может: здесь нет ни ставок, ни
// прайса. Расчёт живёт в lib/b2bCalculator.ts и зовётся на этапе С3. Правило проекта —
// цену считает код, модель её не называет.

/**
 * Откуда взялось значение. Нужно, чтобы менеджер в смете отличал сказанное клиентом
 * от подставленного агентом: смета, в которой это не различить, не поддаётся проверке.
 */
export type SpecOrigin = 'client' | 'default' | 'asked'

export type Said<T> = { value: T; origin: SpecOrigin }

export const said = <T>(value: T, origin: SpecOrigin = 'client'): Said<T> => ({ value, origin })

/** Обработка торца. На цену клиенту не влияет — входит в цену за м² (решение 11.09). */
export type EdgeKind = 'polished' | 'ground' | 'matte' | 'none'

export const EDGE_LABEL: Record<EdgeKind, string> = {
  polished: 'полировка',
  ground: 'шлифовка',
  matte: 'матовая',
  none: 'без обработки',
}

export type SpecLine = {
  /** Номер позиции, как её понял разборщик. Нужен, чтобы вопрос указывал на позицию. */
  n: number
  /** Материал словами клиента: «прозрачное 4 мм», «зеркало», «бронза Дельта». */
  material: Said<string> | null
  /** Материал, найденный в справочнике. null — не опознан, считать нечем. */
  materialId: number | null
  thicknessMm: Said<number> | null
  widthMm: Said<number> | null
  heightMm: Said<number> | null
  quantity: Said<number> | null
  edge: Said<EdgeKind> | null
  tempered: Said<boolean> | null
  facet: Said<boolean> | null
  holes: Said<number> | null
  cutouts: Said<number> | null
  /** Слова клиента про эту позицию — чтобы менеджер проверил разбор по первоисточнику. */
  quote: string | null
}

export type QuoteSpec = {
  inquiryId: number | null
  lines: SpecLine[]
  /** Доставка или самовывоз, если сказано. На цену позиций не влияет. */
  delivery: Said<'pickup' | 'delivery'> | null
  comment: string | null
}

export const emptyLine = (n: number): SpecLine => ({
  n,
  material: null, materialId: null,
  thicknessMm: null, widthMm: null, heightMm: null, quantity: null,
  edge: null, tempered: null, facet: null, holes: null, cutouts: null,
  quote: null,
})

// ── Полнота ───────────────────────────────────────────────────────────────────

/**
 * Поля, без которых цены не существует. Кромки здесь нет намеренно: она входит в
 * цену за м², ответ клиента её не меняет (b2bCalculator считает кромку строкой
 * СЕБЕСТОИМОСТИ). Спросить про неё всё равно надо — решение владельца 06.12, — но
 * вопрос идёт вместе со сметой, а не вместо неё.
 */
export type SpecGap = 'material' | 'thickness' | 'size' | 'count'

export const GAP_LABEL: Record<SpecGap, string> = {
  material: 'какое стекло или зеркало',
  thickness: 'толщина',
  size: 'размеры',
  count: 'количество',
}

/** Количество по умолчанию — 1 штука (решение владельца 06.12). */
export function withDefaults(line: SpecLine): SpecLine {
  return line.quantity ? line : { ...line, quantity: said(1, 'default') }
}

/**
 * Пробел по материалу — это когда КЛИЕНТ не сказал, что ему нужно. Отсутствие
 * `materialId` сюда не входит: клиент своё дело сделал, а нет ли такого стекла в нашем
 * справочнике — наша забота, и это отказ (`unresolvedMaterials`), а не вопрос к нему.
 */
export function lineGaps(line: SpecLine): SpecGap[] {
  const l = withDefaults(line)
  const gaps: SpecGap[] = []
  if (!l.material) gaps.push('material')
  if (!l.thicknessMm) gaps.push('thickness')
  if (!l.widthMm || !l.heightMm) gaps.push('size')
  if (!l.quantity) gaps.push('count')
  return gaps
}

/**
 * Материалы, названные клиентом, но не найденные в справочнике. Это не пробел ТЗ, а
 * повод отказать с причиной: «тонированного такого нет, есть бронза».
 */
export function unresolvedMaterials(spec: QuoteSpec): string[] {
  return spec.lines
    .filter(l => l.material && l.materialId == null)
    .map(l => l.material!.value)
}

/** Кромка не блокирует смету, но спросить про неё надо. true — ещё не спрашивали. */
export function needsEdgeQuestion(line: SpecLine): boolean {
  return line.edge == null
}

// ── Чего мы не делаем ─────────────────────────────────────────────────────────

export type Impossible = { what: string; why: string; instead: string | null }

/**
 * Решения владельца, а не свойства оборудования, поэтому список живёт в коде рядом с
 * контрактом, а не угадывается моделью. Отказ выдаётся с причиной и заменой —
 * молчание клиенту не отправляется (решение 06.12).
 */
export function impossibleReasons(line: SpecLine): Impossible[] {
  const out: Impossible[] = []
  const t = line.thicknessMm?.value
  if (t === 12) {
    out.push({ what: 'стекло 12 мм', why: 'с 12 мм не работаем', instead: 'можем 10 мм' })
  }
  if (line.facet?.value) {
    out.push({ what: 'фацет', why: 'фацет не делаем', instead: null })
  }
  return out
}

// ── Ответ сметчика ────────────────────────────────────────────────────────────

export type QuoteLine = {
  n: number
  title: string
  materialId: number
  quantity: number
  total: number
  /** Что внутри цены этой строки: «закалка и кромка включены». */
  included: string[]
}

/**
 * Ровно три исхода, четвёртого нет. Либо полная смета, либо вопрос, либо отказ:
 * цену по неполному ТЗ не называем даже вилкой (решение владельца 06.12).
 */
export type QuoteResult =
  | {
      kind: 'quote'
      lines: QuoteLine[]
      total: number
      /** Что агент подставил сам — отдельно от того, что сказал клиент. */
      assumptions: string[]
      /** Вопросы, которые идут вместе со сметой и её не задерживают. */
      questions: string[]
    }
  | { kind: 'incomplete'; gaps: SpecGap[]; questions: string[]; materialChoices?: { line: number; options: { id: number; name: string }[] }[] }
  | { kind: 'refused'; reasons: Impossible[] }

/** Готова ли смета к расчёту: ни одного пробела ни в одной позиции. */
export function specReady(spec: QuoteSpec): boolean {
  return spec.lines.length > 0 && spec.lines.every(l => lineGaps(l).length === 0)
}

/** Все пробелы заявки без повторов — для вопроса одним сообщением, а не серией. */
export function specGaps(spec: QuoteSpec): SpecGap[] {
  const seen = new Set<SpecGap>()
  for (const l of spec.lines) for (const g of lineGaps(l)) seen.add(g)
  return [...seen]
}

/** Что агент подставил сам. Пустой список — значит всё из слов клиента. */
export function assumptionsOf(spec: QuoteSpec): string[] {
  const out: string[] = []
  for (const l of spec.lines) {
    const q = withDefaults(l).quantity
    if (q?.origin === 'default') out.push(`позиция ${l.n}: посчитано на ${q.value} шт — количество не названо`)
  }
  return out
}
