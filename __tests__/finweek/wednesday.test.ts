import { describe, it, expect } from 'vitest'
import { earnBlock, incomeBlock, cashBlock, decideBlock, type Figure, type EntryRow, type Req } from '@/lib/finplan/wednesday'
import type { FundFree } from '@/lib/finplan/availability'
import type { AccountRecon } from '@/lib/accountRecon'
import type { BreakevenModel } from '@/lib/breakeven'

// Приёмка Ф7: каждая сумма экрана «Среда» раскрывается строками, итог которых равен сумме.
const sumOk = (f: Figure) => expect(Math.round(f.lines.reduce((s, l) => s + l.amount * 100, 0))).toBe(Math.round(f.amount * 100))

const entry = (id: number, d: string, amount: number, sub: number | null = null, kind = 'in'): EntryRow =>
  ({ id, entry_date: d, kind, subfund_id: sub, amount, counterparty: `плательщик ${id}`, comment: null })

describe('incomeBlock', () => {
  // Декабрь 2026: среды 02, 09, 16, 23, 30 + хвост 31.12.
  const entries = [
    entry(1, '2026-11-30', 999),            // прошлый месяц той же финнедели — не в декабре
    entry(2, '2026-12-01', 100_000.10),
    entry(3, '2026-12-03', 50_000),
    entry(4, '2026-12-05', 500_000, 77),    // заём — внедоходное
    entry(5, '2026-12-07', 20_000),
    entry(6, '2026-12-08', 30_000),         // после «сегодня»
  ]
  const b = incomeBlock('2026-12', '2026-12-07', 1_000_000, null, entries, new Set([77]))

  it('факт — только деньги клиентов месяца по сегодня', () => {
    expect(b.factToDate.amount).toBe(170_000.1)
    expect(b.factToDate.lines.map(l => l.key)).toEqual(['e2', 'e3', 'e5'])
    sumOk(b.factToDate)
  })
  it('текущий период — неделя до ср 09.12, план периода сходится с расшифровкой', () => {
    expect(b.period?.period.end).toBe('2026-12-09')
    sumOk(b.periodPlan)
    expect(b.periodPlan.amount).toBe(b.period!.plan)
    expect(b.periodFact.amount).toBe(70_000)
    sumOk(b.periodFact)
  })
  it('план нарастающим — исходные планы периодов по текущий, отставание = факт − план', () => {
    expect(b.cumPlan.lines).toHaveLength(2)
    sumOk(b.cumPlan)
    expect(b.gap).toBe(Math.round((b.factToDate.amount - b.cumPlan.amount) * 100) / 100)
  })
  it('опережение прошлой недели видно отдельной строкой плана периода', () => {
    // 01–02.12: 2 рабочих дня из 22 → план ≈ 90 909, пришло 100 000,10
    const carry = b.periodPlan.lines.find(l => l.key === 'carry')
    expect(carry?.label).toMatch(/опережение/)
    expect(carry!.amount).toBe(Math.round((b.period!.plan - b.period!.base) * 100) / 100)
    expect(carry!.amount < 0).toBe(true)
  })
  it('без плана месяца — пустые расшифровки, не ноль-план', () => {
    const n = incomeBlock('2026-12', '2026-12-07', null, null, entries, new Set([77]))
    expect(n.period).toBeNull()
    expect(n.cumPlan.lines).toHaveLength(0)
    expect(n.factToDate.amount).toBe(170_000.1)
  })
})

const free = new Map<number, FundFree>([
  [1, { fund_id: 1, available: 300_000, reserved: 120_000, free: 180_000 }],
  [2, { fund_id: 2, available: 50_000.5, reserved: 0, free: 50_000.5 }],
])
const names = new Map([[1, 'Зарплата'], [2, 'Аренда']])
const req = (id: number, fund_id: number, amount: number, status: string, week_end: string, approved: number | null = null, closed: string | null = null): Req =>
  ({ id, fund_id, amount, approved_amount: approved, status, week_end, closed_at: closed, counterparty: `поставщик ${id}` })
const reqs = [
  req(1, 1, 150_000, 'approved', '2026-12-02', 150_000),
  req(2, 1, 200_000, 'pending', '2026-12-09'),
  req(3, 2, 40_000, 'pending', '2026-12-09'),
  req(4, 2, 10_000, 'approved', '2026-12-09', 10_000),
  req(5, 1, 5_000, 'approved', '2026-12-02', 5_000, '2026-12-04T10:00:00Z'),
  req(6, 2, 99_000, 'pending', '2026-12-16'),
]
const pays = [{ request_id: 1, amount: 30_000 }]

describe('cashBlock', () => {
  const recon = (account: string, current: number | null): AccountRecon =>
    ({ account, current, asOf: '2026-12-07', checks: [], flowsWithoutAnchor: 0, anchor: current == null ? null : { account, as_of: '2026-12-01', balance: 1, source: 'bank' } })
  const c = cashBlock([recon('40702810000000001234', 410_000.25), recon('касса', 12_000), recon('карта', null)], a => a, free, names, reqs, pays, new Set(['2026-12-02']))
  it('остатки — только счета с опорой; без опоры названы отдельно', () => {
    expect(c.balances.amount).toBe(422_000.25)
    expect(c.noAnchor).toEqual(['карта'])
    sumOk(c.balances)
  })
  it('резерв — одобрено минус оплачено в утверждённых неделях, закрытые не держат', () => {
    expect(c.reserved.lines.map(l => l.key)).toEqual(['q1'])
    expect(c.reserved.amount).toBe(120_000)
    sumOk(c.reserved)
  })
  it('фонды и свободное раскрываются по фондам', () => {
    expect(c.inFunds.amount).toBe(350_000.5)
    expect(c.free.amount).toBe(230_000.5)
    sumOk(c.inFunds); sumOk(c.free)
  })
})

describe('decideBlock', () => {
  const d = decideBlock('2026-12-09', reqs, pays, free, names)
  it('на рассмотрении — заявки этой недели', () => {
    expect(d.pending.lines.map(l => l.key)).toEqual(['q2', 'q3'])
    expect(d.pending.amount).toBe(240_000)
    sumOk(d.pending)
  })
  it('дефицит — запрошенное сверх свободного по фонду', () => {
    expect(d.deficit.lines).toEqual([expect.objectContaining({ key: 'f1', amount: 20_000 })])
    sumOk(d.deficit)
  })
  it('одобрено и не оплачено — по всем неделям, закрытые не входят', () => {
    expect(d.approvedUnpaid.lines.map(l => l.key)).toEqual(['q1', 'q4'])
    expect(d.approvedUnpaid.amount).toBe(130_000)
    sumOk(d.approvedUnpaid)
  })
})

describe('earnBlock', () => {
  const model: BreakevenModel = {
    incomes: [{ name: 'Стекло', plan: 3_000_000, vars: [{ name: 'материалы', pct: 60 }] }, { name: 'Изделия', plan: 1_000_000, vars: [{ name: 'материалы', pct: 40 }] }],
    funds: { invest: 10, training: 0, reserve: 0, prodBonus: 0 }, ownerPct: 0, ownerRub: 0, overflowBonusPct: 0,
    fixed: [{ name: 'Оклады', amount: 900_000 }],
  }
  it('план выручки раскрывается направлениями, ТБ2 ≥ ТБ1', () => {
    const e = earnBlock(model, 3_500_000, true)
    sumOk(e.revenuePlan)
    expect(e.revenuePlan.amount).toBe(4_000_000)
    expect(e.tb1).toBe(Math.round(900_000 / 0.45))
    expect(e.tb2! >= e.tb1!).toBe(true)
    expect(e.why).toBeNull()
  })
  it('нет модели или маржи — причина вместо числа', () => {
    expect(earnBlock(null, null, false).why).toBeTruthy()
    const bad = earnBlock({ ...model, incomes: [{ name: 'x', plan: 1, vars: [{ name: 'м', pct: 100 }] }] }, null, false)
    expect(bad.tb1).toBeNull()
    expect(bad.why).toMatch(/маржа/)
  })
})
