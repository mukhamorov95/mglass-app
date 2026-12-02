// Д4 (docs/intake/INTAKE_ROUTE.md): скидка клиента — единственный множитель, который
// действует сразу на все будущие просчёты этого клиента.
//
// Право её менять уже стоит в базе: триггер guard_b2b_client_money пускает только
// менеджера и владельца и не даёт поставить больше собственного лимита
// (users.max_discount_percent). Чего не было — следа: кто и зачем поменял. В
// activity_log по b2b_clients не было ни одной записи.
//
// Поэтому причина — такое же обязательное поле, как у договорной цены (Д3), и из
// такого же закрытого списка: свободный текст через месяц становится «договорились».

export type DiscountChangeReason =
  | 'new_partner'   // стартовая скидка новому партнёру
  | 'volume'        // выросший объём закупки
  | 'owner'         // решение владельца
  | 'competitor'    // выравнивание по предложению конкурента
  | 'fix'           // в карточке была неверная цифра

export const DISCOUNT_CHANGE_REASONS: { value: DiscountChangeReason; label: string; hint: string }[] = [
  { value: 'volume',     label: 'Объём закупки',        hint: 'Клиент вырос, скидка пересмотрена' },
  { value: 'new_partner', label: 'Новый партнёр',       hint: 'Стартовые условия' },
  { value: 'owner',      label: 'Решение владельца',    hint: 'Условия согласовал владелец' },
  { value: 'competitor', label: 'Выравнивание по рынку', hint: 'Ответ на предложение конкурента' },
  { value: 'fix',        label: 'Ошибка в карточке',    hint: 'В карточке стояла неверная цифра' },
]

const VALUES = new Set<string>(DISCOUNT_CHANGE_REASONS.map(r => r.value))

export function isDiscountChangeReason(v: unknown): v is DiscountChangeReason {
  return typeof v === 'string' && VALUES.has(v)
}

export function discountReasonLabel(v: unknown): string | null {
  return isDiscountChangeReason(v) ? DISCOUNT_CHANGE_REASONS.find(r => r.value === v)!.label : null
}

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** Поменялась ли скидка. Пустое поле и «0» — одно и то же: скидки нет. */
export function discountChanged(before: unknown, after: unknown): boolean {
  return num(before) !== num(after)
}

/**
 * Что мешает сохранить карточку. null — можно сохранять.
 *
 * `maxDiscount` — лимит самого пользователя (`users.max_discount_percent`); проверка
 * тут нужна, чтобы сказать это словами до запроса, а не поймать 42501 из триггера.
 * База остаётся главной: экранная проверка её не заменяет.
 */
export function discountChangeBlocker(args: {
  before: unknown
  after: unknown
  reason: unknown
  maxDiscount?: number | null
  isOwner?: boolean
}): string | null {
  if (!discountChanged(args.before, args.after)) return null
  const after = num(args.after)
  if (after < 0 || after > 100) return 'Скидка клиента — от 0 до 100 %.'
  // Лимит проверяем только если экран его знает. Не знает — проверку делает триггер
  // guard_b2b_client_money, и его сообщение уходит пользователю как есть. Выдуманный
  // лимит (например 0 вместо «неизвестно») запретил бы любую скидку.
  if (!args.isOwner && args.maxDiscount != null && Number.isFinite(Number(args.maxDiscount))) {
    const limit = num(args.maxDiscount)
    if (after > limit) {
      return `Скидка ${after} % выше вашего лимита ${limit} % — её ставит владелец.`
    }
  }
  if (!isDiscountChangeReason(args.reason)) {
    return 'Скидка клиента меняется с причиной — выберите её из списка.'
  }
  return null
}
