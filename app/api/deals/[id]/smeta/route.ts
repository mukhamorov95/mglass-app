import { after, NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { requireDealActor, canSeeDeal } from '@/lib/b2c/dealScope'
import { ESTIMATE_COLS, answerSmetaQuestions, requestSmeta } from '@/lib/deals/smetaServer'
import { SmetaInputError } from '@/lib/deals/smetaHandoff'
import { fireSmetchik } from '@/lib/deals/smetchikFire'

export const dynamic = 'force-dynamic'

// Сметчик в карточке сделки.
//   GET  — заявки и сметы по сделке. Себестоимость и строки видят руководство, сметчик,
//          менеджер и закупщик (решение владельца 08.12.2026); клиенту они не уходят нигде:
//          в КП — только позиции и цены (kpContentFromSmeta), сделку клиент не открывает.
//   POST  — «Передать сметчику»: пакет сделки из CRM + проверка, чего не хватает.
//   PATCH — ответы менеджера на вопросы сметчика { answers: { <номер вопроса>: текст } }.
// Смету по строкам отдаёт сметчик через коннектор Claude (lib/mcp/tools.ts → smeta_estimate).
// Заявка и полные ответы сразу запускают сметчика — задачу «Сметчик» в Claude владельца
// (lib/deals/smetchikFire.ts, подписка без кредитов API); не запустился — подберёт расписание.

const COST_ROLES = new Set(['admin', 'ceo', 'commercial', 'cfo', 'manager', 'buyer'])

async function guard(id: string) {
  const actor = await requireDealActor()
  if (actor instanceof NextResponse) return actor
  const dealId = Number(id)
  if (!Number.isFinite(dealId)) return NextResponse.json({ error: 'Некорректный id' }, { status: 400 })
  const svc = createServiceClient()
  const { data: deal } = await svc.from('deals').select('created_by, manager_id').eq('id', dealId).maybeSingle()
  if (!deal) return NextResponse.json({ error: 'Сделка не найдена' }, { status: 404 })
  if (!canSeeDeal(actor, deal as { created_by: string | null; manager_id: string | null })) {
    return NextResponse.json({ error: 'Нет доступа' }, { status: 403 })
  }
  return { actor, dealId, svc }
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard((await params).id)
  if (g instanceof NextResponse) return g
  const { data, error } = await g.svc.from('deal_estimates').select(ESTIMATE_COLS)
    .eq('deal_id', g.dealId).neq('status', 'cancelled').order('created_at', { ascending: false }).limit(5)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const seeCost = COST_ROLES.has(g.actor.role)
  const list = (data ?? []).map(e => {
    const r = e as Record<string, unknown>
    return seeCost ? r : { ...r, cost: undefined, lines: undefined }
  })
  return NextResponse.json({ estimates: list, seeCost }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard((await params).id)
  if (g instanceof NextResponse) return g
  const body = await req.json().catch(() => ({})) as { note?: unknown }
  const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 1000) : null
  try {
    const r = await requestSmeta(g.svc, g.dealId, { id: g.actor.userId, name: g.actor.name }, note)
    const est = r.estimate as { id: number }
    after(() => fireSmetchik(createServiceClient(), est.id, g.dealId).then(() => undefined, () => undefined))
    return NextResponse.json({ estimate: { ...(r.estimate as Record<string, unknown>), cost: undefined, lines: undefined }, missing: r.missing })
  } catch (e) {
    const msg = (e as Error).message
    return NextResponse.json({ error: msg }, { status: e instanceof SmetaInputError ? 400 : 500 })
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard((await params).id)
  if (g instanceof NextResponse) return g
  const body = await req.json().catch(() => ({})) as { answers?: unknown }
  const answers: Record<number, string> = {}
  if (body.answers && typeof body.answers === 'object') {
    for (const [k, v] of Object.entries(body.answers as Record<string, unknown>)) {
      if (/^\d+$/.test(k) && typeof v === 'string' && v.trim()) answers[Number(k)] = v
    }
  }
  if (Object.keys(answers).length === 0) return NextResponse.json({ error: 'Нет ответов' }, { status: 400 })
  try {
    const e = await answerSmetaQuestions(g.svc, g.dealId, answers, g.actor.name)
    // На все вопросы ответили — заявка снова в очереди, сметчик считает дальше.
    const est = e as { id: number; status: string }
    if (est.status === 'requested') after(() => fireSmetchik(createServiceClient(), est.id, g.dealId).then(() => undefined, () => undefined))
    return NextResponse.json({ estimate: { ...(e as Record<string, unknown>), cost: undefined, lines: undefined } })
  } catch (e) {
    const msg = (e as Error).message
    return NextResponse.json({ error: msg }, { status: e instanceof SmetaInputError ? 400 : 500 })
  }
}
