// Кто отметил оплату заказа — по последнему живому платежу. Подпись короткая, чтобы
// влезть в метку «Оплачен · …» в строке заказа; подробности — в подсказке.

export type PaidByPayment = {
  id: number
  source: string | null
  entered_by_name: string | null
  paid_at: string | null
  /** Способ оплаты (payments.method): «Наличные» означает, что денег на счёте нет. */
  method?: string | null
}

export type PaidBy = { label: string | null; title: string }

const BANK = 'bank_statement_import'
const RECONCILE = 'reconcile'
const ADVANCE = 'client_advance'

const ruDate = (d: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d ?? '')
  return m ? `${m[3]}.${m[2]}.${m[1]}` : ''
}

const firstName = (name: string) => name.trim().split(/\s+/)[0]

export function latestPayment<T extends PaidByPayment>(pays: T[]): T | null {
  let best: T | null = null
  for (const p of pays) {
    if (!best || (p.paid_at ?? '') > (best.paid_at ?? '') || ((p.paid_at ?? '') === (best.paid_at ?? '') && p.id > best.id)) best = p
  }
  return best
}

export const CASH = 'Наличные'

/** Оплата наличными: денег на расчётном счёте нет, отгрузочный документ по ней не выписывается. */
export const isCashPayment = (p: { method?: string | null } | null | undefined) => p?.method === CASH

export function paidByOf(p: PaidByPayment | null): PaidBy | null {
  if (!p) return null
  const date = ruDate(p.paid_at)
  const who = p.entered_by_name?.trim() || null
  // Наличные важнее автора: по ним не выписывается УПД, и это видно в строке заказа.
  if (isCashPayment(p)) {
    return { label: 'наличные', title: `Наличными ${date}${who ? `, отметил(а) ${who}` : ''}. УПД по такой оплате не выписывается.` }
  }
  if (p.source === BANK) {
    return { label: 'банк', title: `Пришло по выписке банка ${date}${who ? `, провёл(а) ${who}` : ''}` }
  }
  if (p.source === ADVANCE) {
    return { label: 'аванс', title: `Списано с аванса клиента ${date}` }
  }
  if (p.source === RECONCILE || !who) {
    // Сверка до 14.10 перезаписывала платёж кнопки «Оплачен» и стирала автора.
    return { label: null, title: `Оплата от ${date}: кто отметил — не сохранилось` }
  }
  return { label: firstName(who), title: `Отметил(а) ${who} — оплата от ${date}` }
}
