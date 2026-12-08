// ФП Ф7: главный экран «Среда» — четыре вопроса ТЗ §1. Каждая сумма — Figure:
// число и строки расшифровки, из которых оно сложено, поэтому итог расшифровки
// равен сумме по построению. Деньги — в копейках внутри.
import { buildPeriodPlans, isClientIncome, monthPeriods, type IncomeEntry, type StoredPeriod, type PeriodPlan } from '@/lib/finweek'
import { sumsOf, type ReqLike, type PayLike } from '@/lib/finplan/requests'
import { analyzeBreakeven, whyNoBreakeven, type BreakevenModel } from '@/lib/breakeven'
import type { FundFree } from '@/lib/finplan/availability'
import type { AccountRecon } from '@/lib/accountRecon'

export type Line = { key: string; label: string; amount: number; date?: string; note?: string }
export type Figure = { amount: number; lines: Line[] }

const k = (v: number | null | undefined) => Math.round(Number(v ?? 0) * 100)
const r = (v: number) => v / 100
export const figure = (lines: Line[]): Figure => ({ amount: r(lines.reduce((s, l) => s + k(l.amount), 0)), lines })

// Юнит ДДС → юнит финмодели: ООО — производство (B2B), ИП — розница M-Glass.
export const MODEL_UNIT = { ooo: 'production', ip: 'mglass' } as const

// 1. Сколько нужно заработать за месяц.
export type EarnBlock = {
  revenuePlan: Figure
  tb1: number | null      // постоянные / доля маржи — как лист «ТБ1»
  tb2: number | null      // с фондами из маржи — как лист «ФМ ТБ2»
  why: string | null
  cashPlan: number | null // план денежных поступлений месяца (cashflow_month_plans)
  cashPlanApproved: boolean
}

export function earnBlock(model: BreakevenModel | null, cashPlan: number | null, cashPlanApproved: boolean): EarnBlock {
  if (!model) return { revenuePlan: figure([]), tb1: null, tb2: null, why: 'Финмодели юнита нет', cashPlan, cashPlanApproved }
  const a = analyzeBreakeven(model)
  return {
    revenuePlan: figure((model.incomes ?? []).map((i, n) => ({ key: `inc${n}`, label: i.name, amount: i.plan || 0 }))),
    tb1: a.tbCash, tb2: a.tb1,
    why: a.tbCash == null || a.tb1 == null ? whyNoBreakeven(a, a.fundsShare) : null,
    cashPlan, cashPlanApproved,
  }
}

// 2. Сколько денег должно прийти к этой среде.
export type EntryRow = IncomeEntry & { id: number; counterparty: string | null; comment: string | null }

export type IncomeBlock = {
  period: PeriodPlan | null      // текущий период месяца (неделя до среды или хвост)
  periodPlan: Figure             // исходный план периода + перенос недобора прошлых
  cumPlan: Figure                // исходный план с начала месяца по конец периода
  factToDate: Figure             // деньги клиентов с 1-го по сегодня
  periodFact: Figure             // деньги клиентов за даты текущего периода
  gap: number                    // factToDate − cumPlan: минус — отставание
}

export function incomeBlock(ym: string, today: string, monthPlan: number | null, manual: StoredPeriod[] | null | undefined,
  entries: EntryRow[], nonIncome: ReadonlySet<number>): IncomeBlock {
  const periods = monthPeriods(ym)
  const client = entries.filter(e => isClientIncome(e, nonIncome) && e.entry_date.startsWith(ym) && e.entry_date <= today)
    .sort((a, b) => a.entry_date.localeCompare(b.entry_date) || a.id - b.id)
  const lineOf = (e: EntryRow): Line => ({ key: `e${e.id}`, label: e.counterparty || e.comment || `операция ${e.id}`, amount: Number(e.amount), date: e.entry_date })
  const factByPeriod = periods.map(p => r(client.reduce((s, e) => s + (e.entry_date >= p.start && e.entry_date <= p.end ? k(e.amount) : 0), 0)))
  const rows = monthPlan != null ? buildPeriodPlans(monthPlan, periods, factByPeriod, today, manual) : []
  const idx = rows.findIndex(x => x.current)
  const cur = idx >= 0 ? rows[idx] : null
  const factToDate = figure(client.map(lineOf))
  const cumPlan = figure(rows.slice(0, idx + 1).map(x => ({ key: x.period.end, label: `${x.period.tail ? 'до конца месяца' : 'неделя до ср'} ${x.period.end.slice(8, 10)}.${x.period.end.slice(5, 7)}`, amount: x.base, date: x.period.end })))
  return {
    period: cur,
    periodPlan: cur ? figure([
      { key: 'base', label: 'исходный план периода по рабочим дням', amount: cur.base },
      { key: 'carry', label: cur.plan >= cur.base ? 'недобор прошлых недель' : 'опережение прошлых недель', amount: r(k(cur.plan) - k(cur.base)) },
    ].filter(l => l.key === 'base' || l.amount !== 0)) : figure([]),
    cumPlan,
    factToDate,
    periodFact: cur ? figure(client.filter(e => e.entry_date >= cur.period.start && e.entry_date <= cur.period.end).map(lineOf)) : figure([]),
    gap: r(k(factToDate.amount) - k(cumPlan.amount)),
  }
}

// 3. Сколько денег есть сейчас и сколько можно одобрить.
export type Req = ReqLike & { counterparty?: string | null; comment?: string | null; created_by_name?: string | null }
export type FundRowView = { fund_id: number; name: string; available: number; reserved: number; free: number }

export type CashBlock = {
  balances: Figure               // остатки счетов с опорой
  noAnchor: string[]             // счета без опорного остатка — в сумму не входят
  funds: FundRowView[]
  inFunds: Figure                // деньги фондов (распределено − потрачено)
  reserved: Figure               // одобрено и не оплачено в утверждённых неделях
  free: Figure                   // свободно к одобрению
}

const reqLabel = (q: Req) => `#${q.id} ${q.counterparty || q.comment || ''}`.trim()

export function cashBlock(recons: AccountRecon[], label: (a: string) => string, free: ReadonlyMap<number, FundFree>, fundName: ReadonlyMap<number, string>,
  reqs: Req[], pays: PayLike[], finalWeeks: ReadonlySet<string>): CashBlock {
  const funds = [...free.values()].map(f => ({ ...f, name: fundName.get(f.fund_id) ?? `фонд ${f.fund_id}` }))
  return {
    balances: figure(recons.filter(x => x.current != null).map(x => ({ key: x.account, label: label(x.account), amount: x.current as number,
      note: x.anchor ? `от остатка на ${x.anchor.as_of} (${x.anchor.source === 'bank' ? 'выписка' : 'вручную'})` : undefined }))),
    noAnchor: recons.filter(x => x.current == null).map(x => label(x.account)),
    funds,
    inFunds: figure(funds.map(f => ({ key: `f${f.fund_id}`, label: f.name, amount: f.available }))),
    reserved: figure(reqs.flatMap(q => {
      const s = sumsOf(q, pays, q.week_end != null && finalWeeks.has(q.week_end))
      return s.reserve > 0 ? [{ key: `q${q.id}`, label: `${reqLabel(q)} · ${q.fund_id == null ? 'фонд не назначен' : fundName.get(q.fund_id) ?? ''}`, amount: s.reserve, date: q.week_end ?? undefined, note: `одобрено ${s.approved}, оплачено ${s.paid}` }] : []
    })),
    free: figure(funds.map(f => ({ key: `f${f.fund_id}`, label: f.name, amount: f.free }))),
  }
}

// 4. Что решить на этой неделе (week_end — среда текущей финнедели).
export type DecideBlock = {
  pending: Figure                // заявки недели на рассмотрении
  deficit: Figure                // по фондам: запрошено сверх свободного
  approvedUnpaid: Figure         // одобрено, не оплачено и не закрыто — любые недели
}

export function decideBlock(week: string, reqs: Req[], pays: PayLike[], free: ReadonlyMap<number, FundFree>, fundName: ReadonlyMap<number, string>): DecideBlock {
  const pending = reqs.filter(q => q.week_end === week && q.status === 'pending')
  const askByFund = new Map<number, number>()
  for (const q of pending) if (q.fund_id != null) askByFund.set(q.fund_id, (askByFund.get(q.fund_id) ?? 0) + k(q.amount))
  const deficit: Line[] = []
  for (const [fid, ask] of askByFund) {
    const fr = Math.max(0, k(free.get(fid)?.free))
    if (ask > fr) deficit.push({ key: `f${fid}`, label: fundName.get(fid) ?? `фонд ${fid}`, amount: r(ask - fr), note: `запрошено ${r(ask)}, свободно ${r(fr)}` })
  }
  return {
    pending: figure(pending.map(q => ({ key: `q${q.id}`, label: `${reqLabel(q)} · ${q.fund_id == null ? 'фонд не назначен' : fundName.get(q.fund_id) ?? ''}`, amount: Number(q.amount), note: q.created_by_name ?? undefined }))),
    deficit: figure(deficit),
    approvedUnpaid: figure(reqs.flatMap(q => {
      const s = sumsOf(q, pays, false)
      return s.remaining > 0 ? [{ key: `q${q.id}`, label: `${reqLabel(q)} · ${q.fund_id == null ? 'фонд не назначен' : fundName.get(q.fund_id) ?? ''}`, amount: s.remaining, date: q.week_end ?? undefined, note: `одобрено ${s.approved}, оплачено ${s.paid}` }] : []
    })),
  }
}
