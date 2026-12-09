import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/apiAuth'
import { FIN_ROLES } from '@/lib/accounting/roles'
import { createServiceClient } from '@/lib/supabase-service'
import { whoAmI } from '@/lib/accounting/whoAmI'
import { readPaged } from '@/lib/money/paged'
import { loadOpenInvoices, postBankRow, type BankRow } from '@/lib/accounting/bankPost'
import { matchInvoice } from '@/lib/accounting/bankMatch'
import {
  holdInvoiceLike, indexRules, planBatch, SKIP_LABEL,
  type Plan, type PostingRule, type RuleRow,
} from '@/lib/accounting/postingRules'

// У8: «вот это точно вот это» — одно подтверждение на всё, что закрыто правилами.
// Предпросмотр и применение считают один и тот же план (planBatch), иначе человек
// подтвердит одно, а запишется другое. Откат убирает операции этой пачки целиком.

export const maxDuration = 120

const unitOf = (v: string | null): 'ip' | 'ooo' => (v === 'ooo' ? 'ooo' : 'ip')

type Row = BankRow & { inn?: string | null; purpose?: string | null }
type Loaded = { rows: RuleRow[]; raw: Map<number, Row>; rules: Map<string, PostingRule> }

// Один и тот же план для предпросмотра и записи: иначе человек подтвердит одно, а
// запишется другое. Приход, похожий на оплату счёта, из пачки убираем здесь же.
async function buildPlan(svc: ReturnType<typeof createServiceClient>, loaded: Loaded, unit: 'ip' | 'ooo'): Promise<Plan> {
  const plan = planBatch(loaded.rows, loaded.rules, unit)
  if (!plan.take.some(t => t.row.direction === 'in')) return plan
  let open: Awaited<ReturnType<typeof loadOpenInvoices>> = []
  try { open = await loadOpenInvoices(svc) } catch {
    // Счета не прочитались — весь приход придерживаем: лучше разнести руками,
    // чем закрыть деньгами фонд и оставить счёт висеть.
    return holdInvoiceLike(plan, () => true)
  }
  return holdInvoiceLike(plan, row => {
    const raw = loaded.raw.get(row.id)
    if (!raw) return true
    return !!matchInvoice({ amount: Number(raw.amount), inn: raw.inn ?? null, purpose: raw.purpose ?? null }, open)
  })
}

async function load(svc: ReturnType<typeof createServiceClient>, unit: 'ip' | 'ooo'): Promise<Loaded> {
  const [bank, ruleRows] = await Promise.all([
    readPaged(() => svc.from('bank_statement_rows').select('*').eq('unit', unit).eq('status', 'new').order('id')),
    svc.from('accounting_posting_rules')
      .select('id,unit,direction,inn,counterparty_sample,fund_id,subfund_id,account,auto').eq('unit', unit),
  ])
  const raw = new Map<number, Row>()
  const rows: RuleRow[] = []
  for (const b of bank) {
    const id = Number(b.id)
    raw.set(id, b as Row)
    rows.push({
      id, direction: String(b.direction), inn: (b.inn as string | null) ?? null,
      counterparty: (b.counterparty as string | null) ?? null, amount: Number(b.amount),
      status: String(b.status), payment_id: b.payment_id == null ? null : Number(b.payment_id),
      invoice_id: b.invoice_id == null ? null : Number(b.invoice_id),
    })
  }
  return { rows, raw, rules: indexRules((ruleRows.data ?? []) as PostingRule[]) }
}

export async function GET(req: NextRequest) {
  const guard = await requireRole([...FIN_ROLES])
  if (guard instanceof NextResponse) return guard

  const unit = unitOf(req.nextUrl.searchParams.get('unit'))
  const svc = createServiceClient()
  const loaded = await load(svc, unit)
  const { rows } = loaded
  const plan = await buildPlan(svc, loaded, unit)

  const [funds, subfunds] = await Promise.all([
    svc.from('cashflow_funds').select('id,name').order('id'),
    svc.from('cashflow_subfunds').select('id,name').order('id'),
  ])
  const fundName = new Map((funds.data ?? []).map(f => [Number(f.id), String(f.name)]))
  const subName = new Map((subfunds.data ?? []).map(f => [Number(f.id), String(f.name)]))

  // Группируем по тому, куда уйдут деньги: человек проверяет пять групп, а не 172 строки.
  type Group = { fund_id: number; subfund_id: number | null; fund: string; subfund: string | null; rows: number; amount: number; counterparties: string[] }
  const groups = new Map<string, Group>()
  for (const { row, rule } of plan.take) {
    const key = `${rule.fund_id}|${rule.subfund_id ?? 0}`
    const g = groups.get(key) ?? {
      fund_id: rule.fund_id, subfund_id: rule.subfund_id,
      fund: fundName.get(rule.fund_id) ?? `фонд ${rule.fund_id}`,
      subfund: rule.subfund_id ? subName.get(rule.subfund_id) ?? null : null,
      rows: 0, amount: 0, counterparties: [],
    }
    g.rows += 1
    g.amount += Math.abs(Number(row.amount))
    const cp = (row.counterparty ?? '').trim()
    if (cp && !g.counterparties.includes(cp)) g.counterparties.push(cp)
    groups.set(key, g)
  }

  // «Здесь не понимаю» — с причиной у каждой строки, а не общим числом.
  const askCounts = new Map<string, number>()
  for (const s of plan.skip) askCounts.set(s.reason, (askCounts.get(s.reason) ?? 0) + 1)

  return NextResponse.json({
    unit,
    total: rows.length,
    take: plan.take.length,
    groups: [...groups.values()].sort((a, b) => b.rows - a.rows),
    ask: [...askCounts.entries()].map(([reason, count]) => ({ reason, label: SKIP_LABEL[reason as keyof typeof SKIP_LABEL], count }))
      .sort((a, b) => b.count - a.count),
    askRows: plan.skip.slice(0, 50).map(s => ({
      id: s.row.id, counterparty: s.row.counterparty, amount: Number(s.row.amount),
      direction: s.row.direction, reason: s.reason, label: SKIP_LABEL[s.reason],
    })),
  })
}

export async function POST(req: NextRequest) {
  const guard = await requireRole([...FIN_ROLES])
  if (guard instanceof NextResponse) return guard

  const me = await whoAmI()
  const body = await req.json().catch(() => ({}))
  const unit = unitOf(String(body.unit ?? ''))
  const expected = Number(body.expected) || 0

  const svc = createServiceClient()
  const loaded = await load(svc, unit)
  const { raw } = loaded
  const plan = await buildPlan(svc, loaded, unit)
  if (plan.take.length === 0) return NextResponse.json({ error: 'Разносить нечего' }, { status: 400 })
  // Человек подтверждал конкретное число строк. Изменилось — показываем заново,
  // а не записываем то, чего он не видел.
  if (expected && expected !== plan.take.length) {
    return NextResponse.json({
      error: `Пока вы смотрели, список изменился: было ${expected}, стало ${plan.take.length}. Проверьте ещё раз.`,
    }, { status: 409 })
  }

  // Закрытый месяц пачка не трогает — иначе отчётность уедет задним числом.
  const months = [...new Set(plan.take.map(t => String(raw.get(t.row.id)?.op_date ?? '').slice(0, 7)))].filter(Boolean)
  const { data: locks } = await svc.from('cashflow_period_locks').select('month').eq('unit', unit).in('month', months)
  const locked = new Set((locks ?? []).map(l => String(l.month)))

  const { data: batchRow, error: batchErr } = await svc.from('accounting_posting_batches')
    .insert({ unit, created_by: me.id, created_by_name: me.name }).select('id').maybeSingle()
  if (batchErr || !batchRow) {
    return NextResponse.json({ error: `Пачка не создана: ${batchErr?.message ?? 'нет строки'}` }, { status: 500 })
  }
  const batchId = Number(batchRow.id)

  const done: number[] = []
  const failed: { id: number; error: string }[] = []
  let amountIn = 0
  let amountOut = 0

  for (const { row, rule } of plan.take) {
    const bankRow = raw.get(row.id)
    if (!bankRow) { failed.push({ id: row.id, error: 'строка исчезла' }); continue }
    const month = String(bankRow.op_date ?? '').slice(0, 7)
    if (locked.has(month)) { failed.push({ id: row.id, error: `месяц ${month} закрыт` }); continue }
    const res = await postBankRow(svc, bankRow, {
      fundId: rule.fund_id, subfundId: rule.subfund_id, account: rule.account,
      requestId: null, invoiceId: null,
    }, me)
    if (!res.ok) { failed.push({ id: row.id, error: res.error }); continue }
    done.push(row.id)
    const amount = Math.abs(Number(bankRow.amount))
    if (bankRow.direction === 'in') amountIn += amount; else amountOut += amount
    // Чем разнесено — остаётся и в операции, и в строке выписки: иначе ошибочное правило
    // потом не найти, а откат не поднимет ровно эти строки.
    const [mark, markRow] = await Promise.all([
      svc.from('cashflow_entries').update({ posting_batch_id: batchId, posting_rule_id: rule.id }).eq('id', res.entryId).select('id'),
      svc.from('bank_statement_rows').update({ posting_batch_id: batchId }).eq('id', row.id).select('id'),
    ])
    if (mark.error || !mark.data?.length || markRow.error || !markRow.data?.length) {
      failed.push({ id: row.id, error: `операция записана, но пометка пачки не легла: ${mark.error?.message ?? markRow.error?.message ?? 'ноль строк'} — откат её не поднимет` })
    }
  }

  await svc.from('accounting_posting_batches').update({
    rows_count: done.length, amount_in: amountIn, amount_out: amountOut,
  }).eq('id', batchId)

  return NextResponse.json({ ok: true, batch_id: batchId, done: done.length, failed })
}

export async function PATCH(req: NextRequest) {
  const guard = await requireRole([...FIN_ROLES])
  if (guard instanceof NextResponse) return guard

  const me = await whoAmI()
  const body = await req.json().catch(() => ({}))
  const batchId = Number(body.batch_id)
  if (!(batchId > 0)) return NextResponse.json({ error: 'Нет пачки' }, { status: 400 })

  const svc = createServiceClient()
  const { data: batch } = await svc.from('accounting_posting_batches').select('*').eq('id', batchId).maybeSingle()
  if (!batch) return NextResponse.json({ error: 'Пачка не найдена' }, { status: 404 })
  if (batch.reverted_at) return NextResponse.json({ error: 'Эта пачка уже отменена' }, { status: 409 })

  const { data: entries, error: readErr } = await svc.from('cashflow_entries')
    .select('id,payment_id,entry_date').eq('posting_batch_id', batchId)
  if (readErr) return NextResponse.json({ error: `Операции пачки не прочитаны: ${readErr.message}` }, { status: 500 })

  // Операция, к которой уже привязан платёж, — не наша: пачка таких не создаёт,
  // а если такая нашлась, её судьбу решает человек, а не откат.
  const mine = (entries ?? []).filter(e => !e.payment_id)
  const kept = (entries ?? []).length - mine.length

  const { data: gone, error: delErr } = await svc.from('cashflow_entries')
    .delete().in('id', mine.map(e => Number(e.id))).select('id')
  if (delErr) return NextResponse.json({ error: `Операции не удалены: ${delErr.message}` }, { status: 500 })

  // Строки выписки поднимаем ровно те, что пометила эта пачка.
  const { data: backRows, error: backErr } = await svc.from('bank_statement_rows')
    .update({ status: 'new', entry_id: null, posting_batch_id: null })
    .eq('posting_batch_id', batchId).select('id')
  if (backErr) return NextResponse.json({ error: `Операции удалены, но строки выписки не вернулись в работу: ${backErr.message}` }, { status: 500 })

  await svc.from('accounting_posting_batches')
    .update({ reverted_at: new Date().toISOString(), reverted_by_name: me.name }).eq('id', batchId)

  return NextResponse.json({
    ok: true, removed: gone?.length ?? 0, kept,
    rows_back: backRows?.length ?? 0,
  })
}
