import type { SupabaseClient } from '@supabase/supabase-js'
import { readPaged } from '@/lib/money/paged'
import { loadOpenInvoices, postBankRow, type BankRow } from './bankPost'
import { matchInvoice } from './bankMatch'
import {
  holdInvoiceLike, indexRules, planBatch, SKIP_LABEL,
  type Plan, type PostingRule, type RuleRow,
} from './postingRules'

// У8: разнесение выписки пачкой по правилам справочника. Один код на экран бухгалтера и
// на агента бухгалтерии: иначе «что уйдёт само» и «что показали человеку» разойдутся.
// Правило даёт заготовку; приход, в котором узнаётся оплата счёта, пачка не трогает.

export type Unit = 'ip' | 'ooo'
export type Who = { id: string | null; name: string }
type Row = BankRow & { inn?: string | null; purpose?: string | null }
export type Loaded = { rows: RuleRow[]; raw: Map<number, Row>; rules: Map<string, PostingRule> }

export async function loadBatchInput(svc: SupabaseClient, unit: Unit): Promise<Loaded> {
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

/** Один и тот же план для предпросмотра, записи и агента. */
export async function buildBatchPlan(svc: SupabaseClient, loaded: Loaded, unit: Unit): Promise<Plan> {
  const plan = planBatch(loaded.rows, loaded.rules, unit)
  if (!plan.take.some(t => t.row.direction === 'in')) return plan
  let open: Awaited<ReturnType<typeof loadOpenInvoices>> = []
  try { open = await loadOpenInvoices(svc) } catch {
    // Счета не прочитались — весь приход придерживаем: лучше разнести руками,
    // чем закрыть деньгами фонд и оставить счёт висеть неоплаченным.
    return holdInvoiceLike(plan, () => true)
  }
  return holdInvoiceLike(plan, row => {
    const raw = loaded.raw.get(row.id)
    if (!raw) return true
    return !!matchInvoice({ amount: Number(raw.amount), inn: raw.inn ?? null, purpose: raw.purpose ?? null }, open)
  })
}

export type ApplyResult =
  | { ok: false; status: number; error: string }
  | { ok: true; batchId: number; done: number; amountIn: number; amountOut: number; failed: { id: number; error: string }[] }

/**
 * Записать пачку. `expected` — сколько строк видел человек: разошлось, значит он
 * подтверждал не это, и мы не пишем вслепую. Агент вызывает без `expected`.
 */
export async function applyBatch(
  svc: SupabaseClient, unit: Unit, me: Who, opts: { expected?: number } = {},
): Promise<ApplyResult> {
  const loaded = await loadBatchInput(svc, unit)
  const plan = await buildBatchPlan(svc, loaded, unit)
  if (plan.take.length === 0) return { ok: false, status: 400, error: 'Разносить нечего' }
  if (opts.expected && opts.expected !== plan.take.length) {
    return {
      ok: false, status: 409,
      error: `Пока вы смотрели, список изменился: было ${opts.expected}, стало ${plan.take.length}. Проверьте ещё раз.`,
    }
  }

  // Закрытый месяц пачка не трогает — иначе отчётность уедет задним числом.
  const months = [...new Set(plan.take.map(t => String(loaded.raw.get(t.row.id)?.op_date ?? '').slice(0, 7)))].filter(Boolean)
  const { data: locks } = await svc.from('cashflow_period_locks').select('month').eq('unit', unit).in('month', months)
  const locked = new Set((locks ?? []).map(l => String(l.month)))

  const { data: batchRow, error: batchErr } = await svc.from('accounting_posting_batches')
    .insert({ unit, created_by: me.id, created_by_name: me.name }).select('id').maybeSingle()
  if (batchErr || !batchRow) {
    return { ok: false, status: 500, error: `Пачка не создана: ${batchErr?.message ?? 'нет строки'}` }
  }
  const batchId = Number(batchRow.id)

  const failed: { id: number; error: string }[] = []
  let done = 0
  let amountIn = 0
  let amountOut = 0

  for (const { row, rule } of plan.take) {
    const bankRow = loaded.raw.get(row.id)
    if (!bankRow) { failed.push({ id: row.id, error: 'строка исчезла' }); continue }
    const month = String(bankRow.op_date ?? '').slice(0, 7)
    if (locked.has(month)) { failed.push({ id: row.id, error: `месяц ${month} закрыт` }); continue }
    const res = await postBankRow(svc, bankRow, {
      fundId: rule.fund_id, subfundId: rule.subfund_id, account: rule.account,
      requestId: null, invoiceId: null,
    }, me)
    if (!res.ok) { failed.push({ id: row.id, error: res.error }); continue }
    done += 1
    const amount = Math.abs(Number(bankRow.amount))
    if (bankRow.direction === 'in') amountIn += amount; else amountOut += amount
    // Чем разнесено — остаётся и в операции, и в строке выписки: иначе ошибочное
    // правило потом не найти, а откат не поднимет ровно эти строки.
    const [mark, markRow] = await Promise.all([
      svc.from('cashflow_entries').update({ posting_batch_id: batchId, posting_rule_id: rule.id }).eq('id', res.entryId).select('id'),
      svc.from('bank_statement_rows').update({ posting_batch_id: batchId }).eq('id', row.id).select('id'),
    ])
    if (mark.error || !mark.data?.length || markRow.error || !markRow.data?.length) {
      failed.push({ id: row.id, error: `операция записана, но пометка пачки не легла: ${mark.error?.message ?? markRow.error?.message ?? 'ноль строк'} — откат её не поднимет` })
    }
  }

  await svc.from('accounting_posting_batches').update({
    rows_count: done, amount_in: amountIn, amount_out: amountOut,
  }).eq('id', batchId)

  return { ok: true, batchId, done, amountIn, amountOut, failed }
}

export type RevertResult =
  | { ok: false; status: number; error: string }
  | { ok: true; removed: number; kept: number; rowsBack: number }

export async function revertBatch(svc: SupabaseClient, batchId: number, me: Who): Promise<RevertResult> {
  const { data: batch } = await svc.from('accounting_posting_batches').select('*').eq('id', batchId).maybeSingle()
  if (!batch) return { ok: false, status: 404, error: 'Пачка не найдена' }
  if (batch.reverted_at) return { ok: false, status: 409, error: 'Эта пачка уже отменена' }

  const { data: entries, error: readErr } = await svc.from('cashflow_entries')
    .select('id,payment_id').eq('posting_batch_id', batchId)
  if (readErr) return { ok: false, status: 500, error: `Операции пачки не прочитаны: ${readErr.message}` }

  // Операция, к которой привязан платёж, — не наша: пачка таких не создаёт, а если
  // такая нашлась, её судьбу решает человек, а не откат.
  const mine = (entries ?? []).filter(e => !e.payment_id)
  const kept = (entries ?? []).length - mine.length

  const { data: gone, error: delErr } = await svc.from('cashflow_entries')
    .delete().in('id', mine.map(e => Number(e.id))).select('id')
  if (delErr) return { ok: false, status: 500, error: `Операции не удалены: ${delErr.message}` }

  const { data: backRows, error: backErr } = await svc.from('bank_statement_rows')
    .update({ status: 'new', entry_id: null, posting_batch_id: null })
    .eq('posting_batch_id', batchId).select('id')
  if (backErr) {
    return { ok: false, status: 500, error: `Операции удалены, но строки выписки не вернулись в работу: ${backErr.message}` }
  }

  await svc.from('accounting_posting_batches')
    .update({ reverted_at: new Date().toISOString(), reverted_by_name: me.name }).eq('id', batchId)

  return { ok: true, removed: gone?.length ?? 0, kept, rowsBack: backRows?.length ?? 0 }
}

export { SKIP_LABEL }
