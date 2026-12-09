import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/apiAuth'
import { FIN_ROLES } from '@/lib/accounting/roles'
import { createServiceClient } from '@/lib/supabase-service'
import { whoAmI } from '@/lib/accounting/whoAmI'
import { applyBatch, buildBatchPlan, loadBatchInput, revertBatch } from '@/lib/accounting/batchPost'
import { SKIP_LABEL } from '@/lib/accounting/postingRules'

// У8: «вот это точно вот это» — одно подтверждение на всё, что закрыто правилами.
// Вся работа в lib/accounting/batchPost.ts: тот же код разносит у агента бухгалтерии,
// иначе «что уйдёт само» и «что показали человеку» разошлись бы.

export const maxDuration = 120

const unitOf = (v: string | null): 'ip' | 'ooo' => (v === 'ooo' ? 'ooo' : 'ip')

export async function GET(req: NextRequest) {
  const guard = await requireRole([...FIN_ROLES])
  if (guard instanceof NextResponse) return guard

  const unit = unitOf(req.nextUrl.searchParams.get('unit'))
  const svc = createServiceClient()
  const loaded = await loadBatchInput(svc, unit)
  const plan = await buildBatchPlan(svc, loaded, unit)

  const [funds, subfunds, lastBatch] = await Promise.all([
    svc.from('cashflow_funds').select('id,name').order('id'),
    svc.from('cashflow_subfunds').select('id,name').order('id'),
    // Последняя неотменённая пачка за сутки: её можно откатить, кто бы её ни сделал —
    // человек кнопкой или агент бухгалтерии ночью.
    svc.from('accounting_posting_batches').select('id,created_at,created_by_name,rows_count,amount_in,amount_out')
      .eq('unit', unit).is('reverted_at', null)
      .gte('created_at', new Date(Date.now() - 24 * 3600 * 1000).toISOString())
      .order('id', { ascending: false }).limit(1).maybeSingle(),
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
    total: loaded.rows.length,
    take: plan.take.length,
    groups: [...groups.values()].sort((a, b) => b.rows - a.rows),
    ask: [...askCounts.entries()].map(([reason, count]) => ({ reason, label: SKIP_LABEL[reason as keyof typeof SKIP_LABEL], count }))
      .sort((a, b) => b.count - a.count),
    last: lastBatch.data ?? null,
  })
}

export async function POST(req: NextRequest) {
  const guard = await requireRole([...FIN_ROLES])
  if (guard instanceof NextResponse) return guard

  const me = await whoAmI()
  const body = await req.json().catch(() => ({}))
  const unit = unitOf(String(body.unit ?? ''))
  const res = await applyBatch(createServiceClient(), unit, me, { expected: Number(body.expected) || undefined })
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
  return NextResponse.json({ ok: true, batch_id: res.batchId, done: res.done, failed: res.failed })
}

export async function PATCH(req: NextRequest) {
  const guard = await requireRole([...FIN_ROLES])
  if (guard instanceof NextResponse) return guard

  const me = await whoAmI()
  const body = await req.json().catch(() => ({}))
  const batchId = Number(body.batch_id)
  if (!(batchId > 0)) return NextResponse.json({ error: 'Нет пачки' }, { status: 400 })

  const res = await revertBatch(createServiceClient(), batchId, me)
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
  return NextResponse.json({ ok: true, removed: res.removed, kept: res.kept, rows_back: res.rowsBack })
}
