import { NextRequest, NextResponse } from 'next/server'
import { balancesFromStatement } from '@/lib/accountRecon'
import { requireRole } from '@/lib/apiAuth'
import { FIN_ROLES } from '@/lib/accounting/roles'
import { createServiceClient } from '@/lib/supabase-service'
import { parseStatement, dedupe } from '@/lib/bank/parseStatement'
import { statementCsvFromGrid } from '@/lib/bank/xlsxStatement'
import { pickUnit, unitMismatch } from '@/lib/bank/accountUnit'
import { applyBankOrderPayment, applyBankPayment, loadOpenInvoices, postBankRow, type BankRow } from '@/lib/accounting/bankPost'
import { allocateAdvances, createAdvance, loadAdvanceSummaries, voidAdvance, type AdvanceSummary } from '@/lib/accounting/clientAdvance'
import { recentPaidSince, syncPaidStages } from '@/lib/b2b/paidStage'
import { matchInvoice, type OpenInvoice } from '@/lib/accounting/bankMatch'
import { isLoan, isOwnTransfer } from '@/lib/accounting/bankAuto'
import { whoAmI } from '@/lib/accounting/whoAmI'
import { indexRules, ruleFor, type PostingRule } from '@/lib/accounting/postingRules'

// Б9: загрузка банковской выписки и разнесение её по фондам.
// Строка выписки — кандидат, а не операция: ДДС рождается только после
// подтверждения бухгалтером. Подсказки берём из истории (как разносили этого
// же контрагента) и из одобренных заявок на оплату той же суммы.

export const maxDuration = 120

// Деньги записаны — этап «Оплачен» в заказах датой денег. Сбой — предупреждение: ночная сверка повторит.
async function syncStages(svc: ReturnType<typeof createServiceClient>, warnings: string[]) {
  try { warnings.push(...(await syncPaidStages(svc, { paidSince: recentPaidSince() })).warnings) } catch (e) {
    warnings.push(`Этап «Оплачен» не обновлён: ${e instanceof Error ? e.message : String(e)}`)
  }
}

// Банки отдают 1С-обмен в windows-1251; utf-8 распознаём по отсутствию «замен».
// Выписка ООО приходит .xlsx — лист переводим в CSV и дальше разбираем так же.
async function decode(file: File): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const buf = new Uint8Array(await file.arrayBuffer())
  const zip = buf[0] === 0x50 && buf[1] === 0x4b                       // PK — .xlsx
  const xls = buf[0] === 0xd0 && buf[1] === 0xcf                       // старый .xls
  if (zip || xls || /\.xlsx?$/i.test(file.name)) {
    const XLSX = await import('xlsx')
    const wb = XLSX.read(buf, { type: 'array', cellDates: true })
    const ws = wb.Sheets[wb.SheetNames[0]]
    if (!ws) return { ok: false, error: 'В файле нет ни одного листа' }
    const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, blankrows: false })
    const res = statementCsvFromGrid(grid as Parameters<typeof statementCsvFromGrid>[0])
    return res.ok ? { ok: true, text: res.csv } : res
  }
  const utf = new TextDecoder('utf-8').decode(buf)
  if (!utf.includes('�')) return { ok: true, text: utf }
  try { return { ok: true, text: new TextDecoder('windows-1251').decode(buf) } } catch { return { ok: true, text: utf } }
}

export async function POST(req: NextRequest) {
  const guard = await requireRole([...FIN_ROLES])
  if (guard instanceof NextResponse) return guard

  const form = await req.formData().catch(() => null)
  const file = form?.get('file') as File | null
  const asked = String(form?.get('unit') ?? 'ip') === 'ooo' ? 'ooo' : 'ip'
  // Б10: одно окно загрузки. detect=1 — юнит берём из номера счёта в файле, а выбор
  // на экране остаётся запасным: файл знает лучше (21.10 выписка ООО легла в ИП).
  const detect = String(form?.get('detect') ?? '') === '1'
  if (!file) return NextResponse.json({ error: 'Нужен файл выписки' }, { status: 400 })

  const decoded = await decode(file)
  if (!decoded.ok) return NextResponse.json({ error: decoded.error }, { status: 400 })
  const parsed = parseStatement(decoded.text)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  let unit: 'ip' | 'ooo' = asked
  let unitFromFile = false
  let unitAccount: string | null = null
  if (detect) {
    const pick = pickUnit(parsed.accounts, asked)
    if (!pick.ok) return NextResponse.json({ error: pick.error }, { status: 400 })
    unit = pick.unit; unitFromFile = pick.fromFile; unitAccount = pick.account
  } else {
    const wrongUnit = unitMismatch(parsed.accounts, unit)
    if (wrongUnit) return NextResponse.json({ error: wrongUnit }, { status: 400 })
  }

  const me = await whoAmI()
  const batch = `bank_${file.name}`.slice(0, 80)
  const rows = dedupe(parsed.rows).map(r => ({
    unit, external_key: r.externalKey, doc_no: r.docNo, op_date: r.date,
    amount: r.amount, direction: r.direction, counterparty: r.counterparty,
    inn: r.inn, purpose: r.purpose, account: r.account,
    import_batch: batch, imported_by: me.name,
  }))

  const svc = createServiceClient()
  // ignoreDuplicates: повторная загрузка того же периода не трогает уже
  // разнесённые строки — иначе статус «проведено» слетал бы на «новая».
  const { error, count } = await svc.from('bank_statement_rows')
    .upsert(rows, { onConflict: 'unit,external_key', ignoreDuplicates: true, count: 'exact' })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Остатки банка — опора сверки счетов (ФП Ф3). Сбой записи не отменяет загрузку
  // строк, но называется в ответе.
  const balRows = parsed.balances.flatMap(balancesFromStatement)
    .map(b => ({ unit, account: b.account, as_of: b.as_of, balance: b.balance, source: 'bank', import_batch: batch, entered_by: me.name }))
  let balancesError: string | null = null
  if (balRows.length) {
    const { error: be } = await svc.from('cashflow_account_balances')
      .upsert(balRows, { onConflict: 'unit,account,as_of,source' })
    if (be) balancesError = be.message
  }

  // Сверка с итогами банка: сумма разобранных строк должна совпасть с
  // ВсегоПоступило/ВсегоСписано из выписки. Расхождение = парсер что-то пропустил.
  const inSum = round2(parsed.rows.filter(r => r.direction === 'in').reduce((s, r) => s + r.amount, 0))
  const outSum = round2(parsed.rows.filter(r => r.direction === 'out').reduce((s, r) => s + r.amount, 0))
  const bank = parsed.balances[0] ?? null
  const reconcile = bank && bank.credit != null && bank.debit != null
    ? {
        ok: Math.abs(inSum - bank.credit) < 0.01 && Math.abs(outSum - bank.debit) < 0.01,
        bankIn: bank.credit, bankOut: bank.debit, parsedIn: inSum, parsedOut: outSum,
        opening: bank.opening, closing: bank.closing, account: bank.account,
      }
    : null

  return NextResponse.json({
    ok: true, format: parsed.format, parsed: rows.length, unit, unitFromFile, unitAccount,
    added: count ?? 0, duplicates: rows.length - (count ?? 0),
    empty: rows.length === 0, reconcile, balancesSaved: balancesError ? 0 : balRows.length, balancesError,
  })
}

const round2 = (v: number) => Math.round(v * 100) / 100

export async function GET(req: NextRequest) {
  const guard = await requireRole([...FIN_ROLES])
  if (guard instanceof NextResponse) return guard

  const url = new URL(req.url)
  const unit = url.searchParams.get('unit') === 'ooo' ? 'ooo' : 'ip'
  const status = url.searchParams.get('status') ?? 'new'

  const svc = createServiceClient()

  // Б10: сводка для окна загрузки — по какой дате выписка уже в базе и сколько ждёт
  // разнесения. Пусто у юнита — так и пишем «ни одной строки», а не «0» среди цифр.
  if (url.searchParams.get('summary') === '1') {
    const one = async (u: 'ip' | 'ooo') => {
      const [last, total, fresh] = await Promise.all([
        svc.from('bank_statement_rows').select('op_date').eq('unit', u).order('op_date', { ascending: false }).limit(1).maybeSingle(),
        svc.from('bank_statement_rows').select('id', { count: 'exact', head: true }).eq('unit', u),
        svc.from('bank_statement_rows').select('id', { count: 'exact', head: true }).eq('unit', u).eq('status', 'new'),
      ])
      const err = last.error?.message ?? total.error?.message ?? fresh.error?.message ?? null
      if (err) return { unit: u, error: err }
      return { unit: u, lastDate: (last.data?.op_date as string | null) ?? null, rows: total.count ?? 0, waiting: fresh.count ?? 0 }
    }
    const [ip, ooo] = await Promise.all([one('ip'), one('ooo')])
    return NextResponse.json({ summary: { ip, ooo } })
  }
  const { data: rows, error: rowsErr } = await svc.from('bank_statement_rows')
    .select('*').eq('unit', unit).eq('status', status)
    .order('op_date', { ascending: false }).limit(400)
  if (rowsErr) return NextResponse.json({ error: `Выписка не прочитана: ${rowsErr.message}` }, { status: 500 })

  // У3: правило справочника — первое. Оно по ИНН, поэтому не путается в написании названия.
  const { data: ruleRows } = await svc.from('accounting_posting_rules')
    .select('id,unit,direction,inn,counterparty_sample,fund_id,subfund_id,account,auto').eq('unit', unit)
  const rules = indexRules((ruleRows ?? []) as PostingRule[])

  // Как этого контрагента разносили раньше
  const { data: history } = await svc.from('cashflow_entries')
    .select('kind,fund_id,subfund_id,account,counterparty')
    .eq('unit', unit).not('counterparty', 'is', null)
    .order('id', { ascending: false }).limit(600)
  type Hist = { kind: string; fund_id: number; subfund_id: number | null; account: string | null; counterparty: string | null }
  const byCp = new Map<string, Hist>()
  for (const h of (history ?? []) as Hist[]) {
    const k = `${h.kind}|${(h.counterparty ?? '').trim().toLowerCase()}`
    if (!byCp.has(k)) byCp.set(k, h)
  }

  // Приход ищем среди неоплаченных по платежам счетов: ИНН плательщика, номер счёта в
  // назначении и сумма против ОСТАТКА. Сбой чтения счетов — не пустой подбор, а ошибка словами.
  let open: OpenInvoice[] = []
  let invoicesError: string | null = null
  if (status === 'new') {
    try { open = await loadOpenInvoices(svc) } catch (e) {
      invoicesError = e instanceof Error ? e.message : String(e)
    }
  }
  // Строки со своим счётом (проведённые и с оплатой, проставленной автоподбором) показывают
  // его, даже если он уже оплачен
  const linkedIds = [...new Set((rows ?? []).map(r => Number(r.invoice_id)).filter(n => n > 0))]
  const { data: linked } = linkedIds.length
    ? await svc.from('invoices').select('id,invoice_no,payer_name,amount,order_ids').in('id', linkedIds)
    : { data: [] }
  const linkedBy = new Map((linked ?? []).map(i => [Number(i.id), i]))
  // Оплата проставлена по заказу без счёта — показываем заказ
  const orderPayIds = (rows ?? []).filter(r => r.payment_id && !r.invoice_id).map(r => Number(r.payment_id))
  const { data: orderPays } = orderPayIds.length
    ? await svc.from('payments').select('id, b2b_order_id').in('id', orderPayIds)
    : { data: [] }
  const orderByPay = new Map((orderPays ?? []).map(p => [Number(p.id), Number(p.b2b_order_id) || null]))
  // Строки, записанные авансом клиента: сколько списано на заказы и сколько осталось
  // Сбой — словами: строка-аванс без пометки выглядела бы обычным неразобранным приходом
  let advances = new Map<number, AdvanceSummary>()
  let advancesError: string | null = null
  try { advances = await loadAdvanceSummaries(svc, (rows ?? []).filter(r => r.direction === 'in').map(r => Number(r.id))) } catch (e) {
    advancesError = e instanceof Error ? e.message : String(e)
  }

  // Одобренные заявки — кандидаты на «этот расход уже согласован»
  const { data: reqs } = await svc.from('payment_requests')
    .select('id,amount,counterparty,fund_id,subfund_id,status,desired_date')
    .eq('unit', unit).in('status', ['approved', 'pending']).not('fund_id', 'is', null).limit(300)

  const items = (rows ?? []).map(r => {
    const cp = (r.counterparty ?? '').trim().toLowerCase()
    const hist = byCp.get(`${r.direction}|${cp}`) ?? null
    const match = r.direction === 'out'
      ? (reqs ?? []).find(q =>
          Math.abs(Number(q.amount) - Number(r.amount)) < 0.5 &&
          (!q.counterparty || !cp || q.counterparty.trim().toLowerCase().slice(0, 12) === cp.slice(0, 12)))
      : null
    const own = r.direction === 'in' && isOwnTransfer(r.inn)
    const loan = r.direction === 'in' && isLoan(r.purpose)
    const rule = ruleFor(rules, unit, { id: Number(r.id), direction: String(r.direction), inn: r.inn ?? null, counterparty: r.counterparty ?? null, amount: Number(r.amount) })
    const applied = !!r.payment_id
    const advance = advances.get(Number(r.id)) ?? null
    const auto = r.direction === 'in' && status === 'new' && !applied && !own && !loan && !advance
      ? matchInvoice({ amount: Number(r.amount), inn: r.inn ?? null, purpose: r.purpose ?? null }, open)
      : null
    const had = linkedBy.get(Number(r.invoice_id))
    const paidOrder = applied && !r.invoice_id ? orderByPay.get(Number(r.payment_id)) ?? null : null
    return {
      ...r,
      applied, own, loan, advance,
      order: paidOrder ? { id: paidOrder, no: String(paidOrder).padStart(5, '0') } : null,
      invoice: auto
        ? { ...auto.invoice, partial: auto.partial, rest: auto.rest, over: auto.over }
        : had
          ? { id: Number(had.id), no: String(had.invoice_no), payer: (had.payer_name as string | null) ?? null, amount: Number(had.amount), orders: (had.order_ids as number[]) ?? [] }
          : null,
      suggest: rule
        ? { fund_id: rule.fund_id, subfund_id: rule.subfund_id, account: rule.account, from: 'правило' as const, rule_id: rule.id, auto: rule.auto }
        : hist
          ? { fund_id: hist.fund_id, subfund_id: hist.subfund_id, account: hist.account, from: 'история' as const }
          : match
            ? { fund_id: match.fund_id, subfund_id: match.subfund_id, account: null, from: 'заявка' as const }
            : null,
      request: match ? { id: Number(match.id), status: match.status as string } : null,
    }
  })

  return NextResponse.json({ items, invoices: open, invoicesError, advancesError })
}

export async function PATCH(req: NextRequest) {
  const guard = await requireRole([...FIN_ROLES])
  if (guard instanceof NextResponse) return guard

  const me = await whoAmI()
  const body = await req.json().catch(() => ({}))
  const id = Number(body.id)
  const action = String(body.action ?? 'post')
  if (!(id > 0)) return NextResponse.json({ error: 'Нет строки' }, { status: 400 })

  const svc = createServiceClient()
  const { data: row, error: rowErr } = await svc.from('bank_statement_rows').select('*').eq('id', id).maybeSingle()
  if (rowErr) return NextResponse.json({ error: `Строка не прочитана: ${rowErr.message}` }, { status: 500 })
  if (!row) return NextResponse.json({ error: 'Строка не найдена' }, { status: 404 })

  if (action === 'skip' || action === 'unskip') {
    if (row.status === 'posted') return NextResponse.json({ error: 'Строка уже проведена' }, { status: 409 })
    const { data, error } = await svc.from('bank_statement_rows')
      .update({ status: action === 'skip' ? 'skipped' : 'new' }).eq('id', id).select('id')
    if (error || !data?.length) return NextResponse.json({ error: error?.message ?? 'Строка не обновилась' }, { status: 500 })
    return NextResponse.json({ ok: true })
  }

  // Оплата заказа без проводки в ДДС: строку бухгалтер проведёт потом тем же платежом
  if (action === 'apply') {
    if (row.direction !== 'in') return NextResponse.json({ error: 'Оплата — только приход' }, { status: 400 })
    if (row.payment_id) return NextResponse.json({ error: 'Оплата по строке уже проставлена' }, { status: 409 })
    const invoiceId = Number(body.invoice_id) || 0
    const orderId = Number(body.order_id) || 0
    if (!invoiceId && !orderId) return NextResponse.json({ error: 'Выберите счёт или заказ' }, { status: 400 })
    const note = `Из выписки, проставил(а) ${me.name}`
    const res = invoiceId
      ? await applyBankPayment(svc, row as BankRow, invoiceId, me, { note })
      : await applyBankOrderPayment(svc, row as BankRow, orderId, me, note)
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
    const { error: markErr } = await svc.from('bank_statement_rows')
      .update({ payment_id: res.paymentId, invoice_id: invoiceId || null }).eq('id', id)
    const warnings = [...res.warnings, ...(markErr ? [`Оплата записана, строка выписки не отмечена: ${markErr.message}`] : [])]
    // Заказ клиента с авансом оплачен напрямую — лишнее списание вернётся в остаток аванса
    try { warnings.push(...(await allocateAdvances(svc)).warnings) } catch (e) {
      warnings.push(`Авансы не пересчитаны: ${e instanceof Error ? e.message : String(e)}`)
    }
    await syncStages(svc, warnings)
    return NextResponse.json({ ok: true, payment_id: res.paymentId, invoice: 'invoice' in res ? res.invoice : res.order, warnings })
  }

  if (action === 'advance') {
    const res = await createAdvance(svc, row as BankRow & { inn?: string | null }, {
      clientId: Number(body.client_id) || null,
      appliesFrom: typeof body.applies_from === 'string' && body.applies_from ? body.applies_from : null,
      me,
    })
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
    const summary = (await loadAdvanceSummaries(svc, [id])).get(id) ?? null
    const warnings = [...res.allocated.warnings]
    await syncStages(svc, warnings)
    return NextResponse.json({ ok: true, advance: summary, warnings })
  }

  if (action === 'unadvance') {
    const advanceId = Number(body.advance_id) || 0
    if (!advanceId) return NextResponse.json({ error: 'Нет аванса' }, { status: 400 })
    const res = await voidAdvance(svc, advanceId, me)
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
    const warnings: string[] = []
    await syncStages(svc, warnings)
    return NextResponse.json({ ok: true, voided: res.voided, warnings })
  }

  const fundId = Number(body.fund_id)
  if (!(fundId > 0)) return NextResponse.json({ error: 'Выберите фонд' }, { status: 400 })

  const res = await postBankRow(svc, row as BankRow, {
    fundId,
    subfundId: Number(body.subfund_id) || null,
    account: String(body.account ?? '').trim() || null,
    requestId: Number(body.request_id) || null,
    invoiceId: Number(body.invoice_id) || null,
  }, me)
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
  if (res.paymentId && !row.payment_id) {
    try { res.warnings.push(...(await allocateAdvances(svc)).warnings) } catch (e) {
      res.warnings.push(`Авансы не пересчитаны: ${e instanceof Error ? e.message : String(e)}`)
    }
    await syncStages(svc, res.warnings)
  }
  return NextResponse.json({ ok: true, entry_id: res.entryId, payment_id: res.paymentId, invoice: res.invoice, warnings: res.warnings })
}
