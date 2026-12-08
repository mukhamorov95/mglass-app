import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { requireDealActor, canSeeDeal } from '@/lib/b2c/dealScope'
import { upsertSaleFromContract } from '@/lib/salesLedger'
import { recordPayment, voidPayment } from '@/lib/payments/recordPayment'
import type { PaymentKind, PaymentMethod } from '@/lib/payments/paymentKeys'

export const dynamic = 'force-dynamic'

// Оплаты сделки: предоплата · остаток · остаток за монтаж. Сумма свободная (не из %),
// отметок одного вида может быть несколько, дата поступления (paid_at) отдельно от даты
// записи. Скоуп — как /api/deals: сервис-клиент + requireDealActor/canSeeDeal (RLS —
// защита в глубину). Зарабатывающий менеджер сделки — deals.manager_id.

const KINDS = new Set(['prepay', 'balance', 'install'])
// Как деньги пришли — словами бухгалтерии (crm_sales.payment_method: Наличные / Счёт / Ссылка / Карта).
const METHODS = new Set(['cash', 'account', 'link', 'card'])

async function guard(id: string) {
  const actor = await requireDealActor()
  if (actor instanceof NextResponse) return { err: actor as NextResponse }
  const dealId = Number(id)
  if (!Number.isFinite(dealId)) return { err: NextResponse.json({ error: 'Некорректный id' }, { status: 400 }) }
  const svc = createServiceClient()
  const { data: deal } = await svc.from('deals').select('created_by, manager_id, phone_key').eq('id', dealId).maybeSingle()
  if (!deal) return { err: NextResponse.json({ error: 'Сделка не найдена' }, { status: 404 }) }
  if (!canSeeDeal(actor, deal as { created_by: string | null; manager_id: string | null })) {
    return { err: NextResponse.json({ error: 'Нет доступа' }, { status: 403 }) }
  }
  return { actor, dealId, svc, phoneKey: (deal as { phone_key: string | null }).phone_key }
}

// Договоры клиента — этой сделки и других его сделок (тот же телефон): оплата может гасить любой из них.
async function clientContracts(svc: ReturnType<typeof createServiceClient>, dealId: number, phoneKey: string | null) {
  let ids = [dealId]
  if (phoneKey) {
    const { data } = await svc.from('deals').select('id').eq('phone_key', phoneKey).limit(50)
    ids = [...new Set([dealId, ...((data ?? []) as { id: number }[]).map(d => d.id)])]
  }
  const { data } = await svc.from('contracts').select('id, number, total, deal_id, date').in('deal_id', ids).order('created_at', { ascending: false })
  return (data ?? []) as { id: number; number: string; total: number; deal_id: number; date: string | null }[]
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await guard(id)
  if (g.err) return g.err
  const [pays, contracts] = await Promise.all([
    g.svc.from('deal_payments')
      .select('id, kind, amount, paid_at, entered_by_name, note, invoice_id, method, contract_id, created_at')
      .eq('deal_id', g.dealId).order('paid_at', { ascending: true }),
    clientContracts(g.svc, g.dealId, g.phoneKey),
  ])
  if (pays.error) return NextResponse.json({ error: pays.error.message }, { status: 500 })
  return NextResponse.json({ payments: pays.data ?? [], contracts }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await guard(id)
  if (g.err) return g.err
  const b = await req.json().catch(() => ({})) as { kind?: string; amount?: number; paid_at?: string; note?: string; invoice_id?: number | null; method?: string | null; contract_id?: number | null }
  if (!b.kind || !KINDS.has(b.kind)) return NextResponse.json({ error: 'kind: предоплата/остаток/остаток за монтаж' }, { status: 400 })
  const amount = Number(b.amount)
  if (!Number.isFinite(amount) || amount < 0) return NextResponse.json({ error: 'Некорректная сумма' }, { status: 400 })

  if (b.method && !METHODS.has(b.method)) return NextResponse.json({ error: 'Способ: наличные / расчётный счёт / по ссылке / на карту' }, { status: 400 })
  // Договор — только из договоров этого клиента: чужой номер в оплате — деньги не там.
  let contractId: number | null = null
  if (b.contract_id != null && String(b.contract_id) !== '') {
    contractId = Number(b.contract_id)
    const own = await clientContracts(g.svc, g.dealId, g.phoneKey)
    if (!own.some(c => c.id === contractId)) return NextResponse.json({ error: 'Договор не этого клиента' }, { status: 400 })
  }

  const { data, error } = await g.svc.from('deal_payments').insert({
    deal_id: g.dealId,
    kind: b.kind,
    amount,
    paid_at: b.paid_at || new Date().toISOString().slice(0, 10),
    entered_by: g.actor.userId,
    entered_by_name: g.actor.name,
    note: b.note?.trim() || null,
    // Оплата может закрывать конкретный счёт; без счёта — просто деньги по сделке.
    invoice_id: b.invoice_id != null && Number.isFinite(Number(b.invoice_id)) ? Number(b.invoice_id) : null,
    method: b.method || null,
    contract_id: contractId,
  }).select('id').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // «Продажи M-Glass»: первая оплата по договору заводит продажу (номер заказа, ФИО из
  // договора), каждая оплата — строка денег. Оплата сделки уже записана — сбой здесь её
  // не отменяет, а возвращается предупреждением.
  let ledger: string | null = null
  try {
    let cid = contractId
    if (cid == null) {
      const { data: first } = await g.svc.from('contracts').select('id').eq('deal_id', g.dealId)
        .order('created_at', { ascending: true }).limit(1).maybeSingle()
      cid = (first as { id: number } | null)?.id ?? null
    }
    if (cid == null) ledger = 'В «Продажи M-Glass» не попало: у сделки нет договора'
    else {
      const { data: c } = await g.svc.from('contracts')
        .select('id, number, total, customer, manager_name, product_kind').eq('id', cid).maybeSingle()
      if (!c) ledger = 'В «Продажи M-Glass» не попало: договор не найден'
      else {
        const paidAt = b.paid_at || new Date().toISOString().slice(0, 10)
        const saleId = await upsertSaleFromContract(g.svc, c as Parameters<typeof upsertSaleFromContract>[1], { paidAt, actorName: g.actor.name })
        await recordPayment(g.svc, {
          externalKey: dealPaymentKey(data.id), amount, paidAt,
          kind: KIND_TO_LEDGER[b.kind], method: b.method ? METHOD_TO_LEDGER[b.method] : 'Другое',
          source: 'deal_payment', crmSaleId: saleId,
          enteredBy: g.actor.userId, enteredByName: g.actor.name, note: b.note?.trim() || null,
        })
        if (saleId) await markSale(g.svc, saleId, b.method ? METHOD_TO_BOOK[b.method] : null)
      }
    }
  } catch (e) {
    ledger = `В «Продажи M-Glass» не записалось: ${e instanceof Error ? e.message : String(e)}`
  }
  return NextResponse.json({ ok: true, id: data.id, ledgerWarning: ledger })
}

const dealPaymentKey = (paymentId: number) => `deal:${paymentId}`
const METHOD_TO_BOOK: Record<string, string> = { cash: 'Наличные', account: 'Счёт', link: 'Ссылка', card: 'Карта' }

// Экран «Продажи M-Glass» читает оплату колонками книги (предоплата, «оплачено»),
// поэтому продажу, заведённую приложением, отмечаем так же — по живым платежам.
// Строку, которую уже ведёт книга владельца, не трогаем.
async function markSale(svc: ReturnType<typeof createServiceClient>, saleId: number, method: string | null) {
  const { data: sale } = await svc.from('crm_sales').select('amount, import_batch').eq('id', saleId).maybeSingle()
  const row = sale as { amount: number | null; import_batch: string | null } | null
  if (!row || row.import_batch) return
  const { data: pays } = await svc.from('payments').select('amount, kind').eq('crm_sale_id', saleId).is('voided_at', null)
  const list = (pays ?? []) as { amount: number; kind: string }[]
  const pre = list.filter(p => p.kind === 'prepayment').reduce((a, p) => a + Number(p.amount || 0), 0)
  const all = list.reduce((a, p) => a + Number(p.amount || 0), 0)
  const patch: Record<string, unknown> = {
    prepayment: pre, prepayment_paid: pre > 0,
    remainder_paid: all > 0 && all >= Number(row.amount || 0) - 1,
    updated_at: new Date().toISOString(),
  }
  if (method) patch.payment_method = method
  const { error } = await svc.from('crm_sales').update(patch).eq('id', saleId)
  if (error) throw new Error(`отметка оплаты в продаже: ${error.message}`)
}
const KIND_TO_LEDGER: Record<string, PaymentKind> = { prepay: 'prepayment', balance: 'remainder', install: 'remainder' }
const METHOD_TO_LEDGER: Record<string, PaymentMethod> = { cash: 'Наличные', account: 'Счёт', link: 'Перевод', card: 'Карта' }

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await guard(id)
  if (g.err) return g.err
  const b = await req.json().catch(() => ({})) as { payment_id?: number }
  if (!b.payment_id) return NextResponse.json({ error: 'payment_id обязателен' }, { status: 400 })
  const { error } = await g.svc.from('deal_payments').delete().eq('id', b.payment_id).eq('deal_id', g.dealId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  // В реестре денег строка не удаляется, а снимается — история цела.
  await voidPayment(g.svc, dealPaymentKey(b.payment_id), g.actor.userId).catch(() => {})
  const { data: lp } = await g.svc.from('payments').select('crm_sale_id').eq('external_key', dealPaymentKey(b.payment_id)).maybeSingle()
  const sid = (lp as { crm_sale_id: number | null } | null)?.crm_sale_id
  if (sid) await markSale(g.svc, sid, null).catch(() => {})
  return NextResponse.json({ ok: true })
}
