// Явный контекст объекта важнее автосоздания. По совпавшему телефону
// автоматически не выбираем сделку и не пользуемся её подсказкой exactAddressMatch.
export function validKpDealId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

export function kpDealId(explicit: unknown, ensured?: unknown): number | null {
  if (validKpDealId(explicit)) return explicit
  if (explicit != null || ensured == null || typeof ensured !== 'object') return null
  const result = ensured as { created?: unknown; dealId?: unknown; ambiguous?: unknown }
  return result.created === true && !result.ambiguous && validKpDealId(result.dealId) ? result.dealId : null
}

/** Снимок из карточки содержит обе ссылки. История расчётов передаёт только родителя. */
export function reopenedKpDealId(parentCalcId: unknown, dealId: unknown): number | null {
  return validKpDealId(parentCalcId) && validKpDealId(dealId) ? dealId : null
}
