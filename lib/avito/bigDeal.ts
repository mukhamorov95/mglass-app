// Крупная сделка — от 100 000 ₽ (решение владельца 07.12.2026). Иван её не отдаёт и
// не замолкает: подготовку делает он. Но менеджер сразу видит, что сделка крупная, и
// может подключиться. Сумму берём из предварительной цены карточки или из бюджета,
// который назвал клиент. Считает код, не модель.

export const BIG_DEAL_RUB = 100_000

// «150 000», «150000 ₽», «150к», «150 тыс», «1,2 млн», «до 200 т.р.»
const AMOUNT_RE = /(\d{1,3}(?:[   ]\d{3})+|\d+(?:[.,]\d+)?)\s*(млн|миллион[а-яё]*|тыс[а-яё]*\.?|т\.?\s?р\.?|к(?![а-яё]))?/gi

/** Самая крупная сумма в рублях из текста бюджета. null — суммы нет. */
export function parseBudgetRub(text: string | null | undefined): number | null {
  if (!text) return null
  let best: number | null = null
  for (const m of text.matchAll(AMOUNT_RE)) {
    const base = Number(m[1].replace(/[   ]/g, '').replace(',', '.'))
    if (!Number.isFinite(base)) continue
    const unit = (m[2] ?? '').toLowerCase()
    const k = unit.startsWith('млн') || unit.startsWith('миллион') ? 1_000_000
      : unit.startsWith('тыс') || unit.startsWith('т') || unit === 'к' ? 1_000 : 1
    const rub = Math.round(base * k)
    // Голые числа до тысячи без «к/тыс» — это не бюджет в рублях, а размеры или штуки.
    if (k === 1 && rub < 1000) continue
    if (best == null || rub > best) best = rub
  }
  return best
}

export function dealAmount(est: number | string | null | undefined, budget: string | null | undefined): number | null {
  const a = est == null || est === '' ? null : Number(est)
  const b = parseBudgetRub(budget)
  const vals = [a, b].filter((x): x is number => x != null && Number.isFinite(x))
  return vals.length ? Math.max(...vals) : null
}

export const isBigDeal = (amount: number | null): boolean => amount != null && amount >= BIG_DEAL_RUB
