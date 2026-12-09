import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/apiAuth'
import { FIN_ROLES } from '@/lib/accounting/roles'
import { createServiceClient } from '@/lib/supabase-service'
import { whoAmI } from '@/lib/accounting/whoAmI'
import { readPaged } from '@/lib/money/paged'
import {
  indexRules, normInn, ruleCandidates, validInn,
  type HistEntry, type PostingRule,
} from '@/lib/accounting/postingRules'

// У3 и У9: справочник «контрагент → фонд · подфонд» и кандидаты в правила из повторов.
// Правило — заготовка проводки: деньги в ОДДС попадают только после подтверждения человеком.

const unitOf = (v: string | null): 'ip' | 'ooo' => (v === 'ooo' ? 'ooo' : 'ip')

export async function GET(req: NextRequest) {
  const guard = await requireRole([...FIN_ROLES])
  if (guard instanceof NextResponse) return guard

  const unit = unitOf(req.nextUrl.searchParams.get('unit'))
  const svc = createServiceClient()

  const [rulesRes, fundsRes, subfundsRes] = await Promise.all([
    svc.from('accounting_posting_rules').select('*').eq('unit', unit).order('id'),
    svc.from('cashflow_funds').select('id,name,kind').order('id'),
    svc.from('cashflow_subfunds').select('id,fund_id,name').order('id'),
  ])
  if (rulesRes.error) return NextResponse.json({ error: `Правила не прочитаны: ${rulesRes.error.message}` }, { status: 500 })

  const rules = (rulesRes.data ?? []) as PostingRule[]

  // Кандидаты: как бухгалтер уже разносил этих контрагентов. ИНН в операциях ДДС не
  // хранится — берём его из строк выписки по тому же платежу/контрагенту.
  const entries = await readPaged(() => svc.from('cashflow_entries')
    .select('id,kind,fund_id,subfund_id,account,counterparty,unit')
    .eq('unit', unit).not('counterparty', 'is', null).order('id'))
  const bank = await readPaged(() => svc.from('bank_statement_rows')
    .select('counterparty,inn,direction').eq('unit', unit).not('inn', 'is', null).order('id'))
  const innByName = new Map<string, string>()
  for (const b of bank) {
    const name = String(b.counterparty ?? '').trim().toLowerCase()
    const inn = normInn(b.inn)
    if (name && validInn(inn) && !innByName.has(name)) innByName.set(name, inn)
  }
  const history: HistEntry[] = entries.map(e => ({
    kind: String(e.kind),
    inn: innByName.get(String(e.counterparty ?? '').trim().toLowerCase()) ?? null,
    counterparty: (e.counterparty as string | null) ?? null,
    fund_id: Number(e.fund_id),
    subfund_id: e.subfund_id == null ? null : Number(e.subfund_id),
    account: (e.account as string | null) ?? null,
  }))
  const candidates = ruleCandidates(unit, history, indexRules(rules))

  return NextResponse.json({
    rules,
    candidates,
    funds: fundsRes.data ?? [],
    subfunds: subfundsRes.data ?? [],
    fundsError: fundsRes.error?.message ?? null,
  })
}

export async function POST(req: NextRequest) {
  const guard = await requireRole([...FIN_ROLES])
  if (guard instanceof NextResponse) return guard

  const me = await whoAmI()
  const body = await req.json().catch(() => ({}))
  const unit = unitOf(String(body.unit ?? ''))
  const direction = body.direction === 'in' ? 'in' : 'out'
  const inn = normInn(body.inn)
  const fundId = Number(body.fund_id)

  if (!validInn(inn)) return NextResponse.json({ error: 'ИНН — 10 знаков у организации или 12 у ИП' }, { status: 400 })
  if (!(fundId > 0)) return NextResponse.json({ error: 'Выберите фонд' }, { status: 400 })

  const patch = {
    unit, direction, inn,
    counterparty_sample: String(body.counterparty_sample ?? '').trim() || null,
    fund_id: fundId,
    subfund_id: Number(body.subfund_id) || null,
    account: String(body.account ?? '').trim() || null,
    note: String(body.note ?? '').trim() || null,
    auto: body.auto !== false,
    updated_at: new Date().toISOString(),
    updated_by_name: me.name,
  }

  const { data, error } = await svcUpsert(patch, me)
  if (error) return NextResponse.json({ error: `Правило не сохранено: ${error}` }, { status: 500 })
  return NextResponse.json({ ok: true, rule: data })
}

async function svcUpsert(
  patch: Record<string, unknown>, me: { id: string | null; name: string },
): Promise<{ data: unknown; error: string | null }> {
  const svc = createServiceClient()
  const { data: had } = await svc.from('accounting_posting_rules').select('id')
    .eq('unit', patch.unit as string).eq('direction', patch.direction as string).eq('inn', patch.inn as string)
    .maybeSingle()
  if (had) {
    const { data, error } = await svc.from('accounting_posting_rules')
      .update(patch).eq('id', Number(had.id)).select('*').maybeSingle()
    return { data, error: error?.message ?? (data ? null : 'строка не обновилась') }
  }
  const { data, error } = await svc.from('accounting_posting_rules')
    .insert({ ...patch, created_by: me.id, created_by_name: me.name }).select('*').maybeSingle()
  return { data, error: error?.message ?? (data ? null : 'строка не создалась') }
}

export async function DELETE(req: NextRequest) {
  const guard = await requireRole([...FIN_ROLES])
  if (guard instanceof NextResponse) return guard

  const id = Number(req.nextUrl.searchParams.get('id'))
  if (!(id > 0)) return NextResponse.json({ error: 'Нет правила' }, { status: 400 })
  const svc = createServiceClient()
  // Отвергнутое политикой удаление даёт ноль строк без ошибки — судим по строкам.
  const { data, error } = await svc.from('accounting_posting_rules').delete().eq('id', id).select('id')
  if (error || !data?.length) {
    return NextResponse.json({ error: error?.message ?? 'Правило не удалилось' }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}
