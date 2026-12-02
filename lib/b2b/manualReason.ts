// Д3 (docs/intake/INTAKE_ROUTE.md): у договорной цены — причина из списка.
//
// Договорная цена позиции (`manualTotal`, вписанная руками) — это место, где
// формула уступает человеку. Без причины такая правка остаётся немой дырой: по
// ней нельзя отличить торг от ошибки справочника, а значит нельзя и починить
// справочник. Список закрытый: свободный текст в такой графе через месяц
// превращается в «ок», «как договорились» и не группируется.
//
// Автоматическая раскладка итога (`manualAuto`, lib/b2b/priceOverride.ts) причины
// не требует: там цену поставила система, и она же вправе её пересчитать.

export type ManualPriceReason =
  | 'bargain'      // торг: клиент добился цены
  | 'budget'       // подгон под бюджет клиента
  | 'remake'       // переделка или уступка по нашей вине
  | 'price_error'  // в справочнике неверная цена — правка поверх
  | 'agreement'    // прежняя договорённость с клиентом

export const MANUAL_PRICE_REASONS: { value: ManualPriceReason; label: string; hint: string }[] = [
  { value: 'bargain',     label: 'Торг',                 hint: 'Клиент добился цены на переговорах' },
  { value: 'budget',      label: 'Подгон под бюджет',    hint: 'Уложились в сумму, которую назвал клиент' },
  { value: 'remake',      label: 'Переделка / наша вина', hint: 'Уступка по нашей ошибке' },
  { value: 'price_error', label: 'Ошибка справочника',   hint: 'Прайс считает неверно — правка поверх' },
  { value: 'agreement',   label: 'Прежняя договорённость', hint: 'Цена согласована раньше' },
]

const VALUES = new Set<string>(MANUAL_PRICE_REASONS.map(r => r.value))

export function isManualPriceReason(v: unknown): v is ManualPriceReason {
  return typeof v === 'string' && VALUES.has(v)
}

export function manualReasonLabel(v: unknown): string | null {
  return isManualPriceReason(v) ? MANUAL_PRICE_REASONS.find(r => r.value === v)!.label : null
}

type ReasonItem = {
  localId?: string | null
  /** Пустая строка в поле ввода — это «договорной цены нет», как в lib/b2b/adjustTotal.ts. */
  manualTotal?: unknown
  manualAuto?: boolean
  manualReason?: unknown
}

/** Договорная ли это цена, поставленная человеком (а не раскладкой итога). */
export function isHandPricedItem(it: ReasonItem): boolean {
  if (it.manualAuto) return false
  const v = it.manualTotal
  if (v == null || v === '') return false
  const n = Number(v)
  return Number.isFinite(n) && n > 0
}

/** Нужна ли этой позиции причина, которой пока нет. */
export function needsManualReason(it: ReasonItem): boolean {
  return isHandPricedItem(it) && !isManualPriceReason(it.manualReason)
}

/**
 * Позиции с договорной ценой без причины. Пустой массив — просчёт можно сохранять.
 * Индекс нужен, чтобы назвать позицию человеку: «позиция 3», а не localId.
 */
export function itemsNeedingReason<T extends ReasonItem>(items: T[]): { index: number; item: T }[] {
  return items
    .map((item, i) => ({ index: i + 1, item }))
    .filter(x => needsManualReason(x.item))
}

/** Текст блокиратора сохранения. null — блокировать нечего. */
export function manualReasonBlocker(items: ReasonItem[]): string | null {
  const need = itemsNeedingReason(items)
  if (need.length === 0) return null
  const nums = need.map(x => x.index).join(', ')
  return need.length === 1
    ? `У позиции ${nums} вписана договорная цена — укажите причину.`
    : `У позиций ${nums} вписана договорная цена — укажите причину.`
}

/** Сводка по причинам для отчётов: сколько позиций и на какую сумму по каждой. */
export function reasonTally(
  items: (ReasonItem & { manualTotal?: unknown })[],
): { reason: ManualPriceReason | 'none'; count: number; sum: number }[] {
  const acc = new Map<ManualPriceReason | 'none', { count: number; sum: number }>()
  for (const it of items) {
    if (!isHandPricedItem(it)) continue
    const key: ManualPriceReason | 'none' = isManualPriceReason(it.manualReason) ? it.manualReason : 'none'
    const cur = acc.get(key) ?? { count: 0, sum: 0 }
    cur.count += 1
    cur.sum += Math.round(Number(it.manualTotal) || 0)
    acc.set(key, cur)
  }
  return [...acc.entries()]
    .map(([reason, v]) => ({ reason, ...v }))
    .sort((a, b) => b.sum - a.sum)
}
