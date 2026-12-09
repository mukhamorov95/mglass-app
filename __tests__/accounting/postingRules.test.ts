import { describe, it, expect } from 'vitest'
import {
  validInn, indexRules, ruleFor, planBatch, ruleCandidates,
  type PostingRule, type RuleRow, type HistEntry,
} from '@/lib/accounting/postingRules'

const rule = (p: Partial<PostingRule> = {}): PostingRule => ({
  id: 1, unit: 'ooo', direction: 'out', inn: '7701234567',
  fund_id: 5, subfund_id: 12, account: null, auto: true, ...p,
})

const row = (p: Partial<RuleRow> = {}): RuleRow => ({
  id: 1, direction: 'out', inn: '7701234567', counterparty: 'ООО "Ветро"', amount: 1000, status: 'new', ...p,
})

describe('правило разнесения (У3)', () => {
  it('ИНН организации и ИП годятся, прочее — нет', () => {
    expect(validInn('7701234567')).toBe(true)
    expect(validInn('500100732259')).toBe(true)
    expect(validInn('77012345')).toBe(false)
    expect(validInn(null)).toBe(false)
  })

  it('ищем по ИНН, а не по названию: тот же поставщик пишется в выписке по-разному', () => {
    const rules = indexRules([rule({ counterparty_sample: 'ООО "Ветро"' })])
    const found = ruleFor(rules, 'ooo', row({ counterparty: 'ОБЩЕСТВО С ОГРАНИЧЕННОЙ ОТВЕТСТВЕННОСТЬЮ ВЕТРО' }))
    expect(found?.fund_id).toBe(5)
  })

  it('ИНН с пробелами и дефисами — тот же контрагент', () => {
    const rules = indexRules([rule()])
    expect(ruleFor(rules, 'ooo', row({ inn: '77 0123 45-67' }))?.id).toBe(1)
  })

  it('правило ИП не применяется к выписке ООО', () => {
    const rules = indexRules([rule({ unit: 'ip' })])
    expect(ruleFor(rules, 'ooo', row())).toBeNull()
  })

  it('приход и расход — разные правила: платёж тому же лицу значит другое', () => {
    const rules = indexRules([rule({ direction: 'out' })])
    expect(ruleFor(rules, 'ooo', row({ direction: 'in' }))).toBeNull()
  })
})

describe('что уйдёт пачкой (У8)', () => {
  const rules = indexRules([rule()])

  it('строка с правилом берётся', () => {
    const plan = planBatch([row()], rules, 'ooo')
    expect(plan.take).toHaveLength(1)
    expect(plan.take[0].rule.fund_id).toBe(5)
  })

  it('оплата счёта пачкой не разносится — там решается судьба платежа клиента', () => {
    const plan = planBatch([row({ invoice_id: 42 }), row({ id: 2, payment_id: 7 })], rules, 'ooo')
    expect(plan.take).toHaveLength(0)
    expect(plan.skip.map(s => s.reason)).toEqual(['has_invoice', 'has_invoice'])
  })

  it('уже разобранную строку пачка не трогает', () => {
    expect(planBatch([row({ status: 'posted' })], rules, 'ooo').take).toHaveLength(0)
    expect(planBatch([row({ status: 'skipped' })], rules, 'ooo').skip[0].reason).toBe('not_new')
  })

  it('без ИНН и без правила — человеку, с причиной', () => {
    const plan = planBatch([row({ id: 1, inn: null }), row({ id: 2, inn: '9999999999' })], rules, 'ooo')
    expect(plan.take).toHaveLength(0)
    expect(plan.skip.map(s => s.reason)).toEqual(['no_inn', 'no_rule'])
  })

  it('правило «решать каждый раз» в пачку не идёт', () => {
    const manual = indexRules([rule({ auto: false })])
    expect(planBatch([row()], manual, 'ooo').skip[0].reason).toBe('rule_manual')
  })
})

describe('правило из повторов (У9)', () => {
  const h = (p: Partial<HistEntry> = {}): HistEntry => ({
    kind: 'out', inn: '7701234567', counterparty: 'ООО "Ветро"', fund_id: 5, subfund_id: 12, ...p,
  })

  it('трижды одинаково — кандидат в правило', () => {
    const c = ruleCandidates('ooo', [h(), h(), h()], new Map())
    expect(c).toHaveLength(1)
    expect(c[0]).toMatchObject({ inn: '7701234567', fund_id: 5, subfund_id: 12, times: 3 })
  })

  it('разнобой кандидатом не становится: иначе закрепим случайную ошибку', () => {
    const c = ruleCandidates('ooo', [h(), h(), h({ fund_id: 9 })], new Map())
    expect(c).toHaveLength(0)
  })

  it('двух раз мало', () => {
    expect(ruleCandidates('ooo', [h(), h()], new Map())).toHaveLength(0)
  })

  it('там, где правило уже есть, кандидата не предлагаем', () => {
    const existing = indexRules([rule()])
    expect(ruleCandidates('ooo', [h(), h(), h()], existing)).toHaveLength(0)
  })

  it('операции без ИНН в кандидаты не идут', () => {
    expect(ruleCandidates('ooo', [h({ inn: null }), h({ inn: null }), h({ inn: null })], new Map())).toHaveLength(0)
  })
})

describe('приход, похожий на оплату счёта (У8, защита)', () => {
  const rules = indexRules([rule({ direction: 'in' })])
  const income = (p: Partial<RuleRow> = {}) => row({ direction: 'in', ...p })

  it('узнанный счёт убирается из пачки: иначе деньги в фонде, а счёт висит неоплаченным', async () => {
    const { holdInvoiceLike, planBatch: plan } = await import('@/lib/accounting/postingRules')
    const held = holdInvoiceLike(plan([income()], rules, 'ooo'), () => true)
    expect(held.take).toHaveLength(0)
    expect(held.skip[0].reason).toBe('looks_like_invoice')
  })

  it('расход по тому же правилу остаётся в пачке', async () => {
    const { holdInvoiceLike, planBatch: plan } = await import('@/lib/accounting/postingRules')
    const both = indexRules([rule({ direction: 'in' }), rule({ id: 2, direction: 'out' })])
    const held = holdInvoiceLike(plan([income({ id: 1 }), row({ id: 2 })], both, 'ooo'), () => true)
    expect(held.take.map(t => t.row.id)).toEqual([2])
  })
})
