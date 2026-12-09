// У3/У8/У9: правило разнесения выписки. Чистые правила отдельно от базы — «что считается
// уверенным совпадением» должно жить в одном месте, иначе экран, пачка и агент разойдутся.
//
// Ищем по ИНН, а не по названию: в выписке один и тот же поставщик приходит как
// «ООО "Ветро"», «ООО ВЕТРО» и «Общество с ограниченной ответственностью Ветро», а ИНН
// у него один. Правило — заготовка проводки, а не проводка: деньги в ОДДС попадают
// только после подтверждения человеком.

export type PostingRule = {
  id: number
  unit: 'ip' | 'ooo'
  direction: 'in' | 'out'
  inn: string
  counterparty_sample?: string | null
  fund_id: number
  subfund_id: number | null
  account: string | null
  auto: boolean
}

export type RuleRow = {
  id: number
  direction: string
  inn: string | null
  counterparty: string | null
  amount: number | string
  status?: string | null
  payment_id?: number | null
  invoice_id?: number | null
}

export const normInn = (v: unknown): string => String(v ?? '').replace(/\D/g, '')

export const ruleKey = (unit: string, direction: string, inn: string) =>
  `${unit}|${direction}|${normInn(inn)}`

/** ИНН — 10 знаков у организации, 12 у ИП. Всё прочее правилом быть не может: по нему не найти. */
export function validInn(v: unknown): boolean {
  const s = normInn(v)
  return s.length === 10 || s.length === 12
}

export function indexRules(rules: PostingRule[]): Map<string, PostingRule> {
  const m = new Map<string, PostingRule>()
  for (const r of rules) m.set(ruleKey(r.unit, r.direction, r.inn), r)
  return m
}

export function ruleFor(rules: Map<string, PostingRule>, unit: string, row: RuleRow): PostingRule | null {
  if (!validInn(row.inn)) return null
  return rules.get(ruleKey(unit, row.direction, row.inn ?? '')) ?? null
}

export type PlanItem = { row: RuleRow; rule: PostingRule }
export type SkipReason =
  | 'no_inn' | 'no_rule' | 'rule_manual' | 'not_new' | 'has_invoice' | 'zero_amount'
  | 'looks_like_invoice'

export type Plan = {
  take: PlanItem[]
  skip: { row: RuleRow; reason: SkipReason }[]
}

/**
 * Что уйдёт пачкой, а что останется человеку. Строку с привязанным счётом или оплатой
 * не трогаем: там решается судьба платежа клиента, и правило по контрагенту про это
 * ничего не знает.
 */
export function planBatch(rows: RuleRow[], rules: Map<string, PostingRule>, unit: string): Plan {
  const take: PlanItem[] = []
  const skip: { row: RuleRow; reason: SkipReason }[] = []
  for (const row of rows) {
    const amount = Number(row.amount)
    if (row.status && row.status !== 'new') { skip.push({ row, reason: 'not_new' }); continue }
    if (!(Math.abs(amount) > 0)) { skip.push({ row, reason: 'zero_amount' }); continue }
    if (row.invoice_id || row.payment_id) { skip.push({ row, reason: 'has_invoice' }); continue }
    if (!validInn(row.inn)) { skip.push({ row, reason: 'no_inn' }); continue }
    const rule = ruleFor(rules, unit, row)
    if (!rule) { skip.push({ row, reason: 'no_rule' }); continue }
    if (!rule.auto) { skip.push({ row, reason: 'rule_manual' }); continue }
    take.push({ row, rule })
  }
  return { take, skip }
}

export const SKIP_LABEL: Record<SkipReason, string> = {
  looks_like_invoice: 'похоже на оплату счёта — разносить надо вместе со счётом',
  no_inn: 'без ИНН — правило не к чему привязать',
  no_rule: 'правила ещё нет',
  rule_manual: 'правило есть, но помечено «решать каждый раз»',
  not_new: 'строка уже разобрана',
  has_invoice: 'это оплата счёта — разносится вместе со счётом',
  zero_amount: 'нулевая сумма',
}

/**
 * Приход, в котором узнаётся оплата счёта, пачка не трогает — даже если правило по
 * контрагенту есть. Иначе деньги лягут в фонд, а счёт останется висеть неоплаченным,
 * и человек этого не увидит: в ОДДС всё сошлось.
 */
export function holdInvoiceLike(plan: Plan, looksLikeInvoice: (row: RuleRow) => boolean): Plan {
  const take: PlanItem[] = []
  const skip = [...plan.skip]
  for (const item of plan.take) {
    if (item.row.direction === 'in' && looksLikeInvoice(item.row)) {
      skip.push({ row: item.row, reason: 'looks_like_invoice' })
    } else take.push(item)
  }
  return { take, skip }
}

// ——— У9: правило рождается из повторов, а не из головы ———

export type HistEntry = { kind: string; inn?: string | null; counterparty: string | null; fund_id: number; subfund_id: number | null; account?: string | null }

export type Candidate = {
  unit: 'ip' | 'ooo'
  direction: 'in' | 'out'
  inn: string
  counterparty_sample: string | null
  fund_id: number
  subfund_id: number | null
  account: string | null
  times: number
}

/**
 * Кандидат в правило: один и тот же контрагент не меньше `minTimes` раз разнесён одинаково,
 * и ни разу иначе. Разнобой — не правило, а вопрос человеку: так мы не закрепим случайную
 * ошибку, повторённую дважды.
 */
export function ruleCandidates(
  unit: 'ip' | 'ooo', history: HistEntry[], existing: Map<string, PostingRule>, minTimes = 3,
): Candidate[] {
  type Acc = { fund: number; sub: number | null; account: string | null; times: number; other: boolean; sample: string | null }
  const acc = new Map<string, Acc>()
  for (const h of history) {
    const inn = normInn(h.inn)
    if (!validInn(inn)) continue
    const direction = h.kind === 'in' ? 'in' : 'out'
    const key = ruleKey(unit, direction, inn)
    if (existing.has(key)) continue
    const cur = acc.get(key)
    if (!cur) {
      acc.set(key, { fund: h.fund_id, sub: h.subfund_id ?? null, account: h.account ?? null, times: 1, other: false, sample: h.counterparty })
      continue
    }
    if (cur.fund === h.fund_id && cur.sub === (h.subfund_id ?? null)) cur.times += 1
    else cur.other = true
  }
  const out: Candidate[] = []
  for (const [key, a] of acc) {
    if (a.other || a.times < minTimes) continue
    const [, direction, inn] = key.split('|')
    out.push({
      unit, direction: direction as 'in' | 'out', inn,
      counterparty_sample: a.sample, fund_id: a.fund, subfund_id: a.sub, account: a.account, times: a.times,
    })
  }
  return out.sort((x, y) => y.times - x.times)
}
