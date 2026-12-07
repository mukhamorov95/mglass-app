import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { canSeeDeal, requireDealActor } from '@/lib/b2c/dealScope'
import { WON_STAGE } from '@/lib/crm/appDeals'
import { appStages, salesStatuses } from '@/lib/crm/pipelineFetch'
import { parseLossReason } from '@/lib/crm/lossReasons'
import { missingForStage, missingMessage } from '@/lib/crm/stageRequirements'

// CRM Р4а: смена этапа сделки приложения — перенос карточки в воронке.
// { stage } — открытый этап или «Успешно реализовано»; { lost: true, reason } — проиграна.
// Сделки amo отсюда не меняются: у них system_of_record = 'amo', и amo только читается.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await requireDealActor()
  if (actor instanceof NextResponse) return actor
  const id = Number((await params).id)
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Неверная сделка' }, { status: 400 })
  const b = (await req.json().catch(() => ({}))) as { stage?: unknown; lost?: unknown; reason?: unknown }

  const svc = createServiceClient()
  const { data: deal, error: dErr } = await svc.from('deals')
    .select('id, stage, system_of_record, created_by, manager_id, lost_at, won_at, product, address, price').eq('id', id).maybeSingle()
  if (dErr) return NextResponse.json({ error: dErr.message }, { status: 500 })
  if (!deal || !canSeeDeal(actor, deal)) return NextResponse.json({ error: 'Сделка не найдена' }, { status: 404 })
  if (deal.system_of_record !== 'app') return NextResponse.json({ error: 'Эта сделка ведётся в amo — этап меняется там' }, { status: 409 })

  const now = new Date().toISOString()
  let patch: Record<string, unknown>
  let toStage: string
  if (b.lost === true) {
    const reason = parseLossReason(b.reason)
    if (!reason) return NextResponse.json({ error: 'Выберите причину отказа из списка' }, { status: 400 })
    patch = { lost_at: now, lost_reason: reason, won_at: null }
    toStage = `Не реализовано: ${reason}`
  } else {
    let stages: string[]
    try { stages = appStages((await salesStatuses())._embedded.statuses) }
    catch (e) { return NextResponse.json({ error: `amo не ответил: ${(e as Error).message.slice(0, 160)}` }, { status: 502 }) }
    const stage = typeof b.stage === 'string' ? b.stage.trim() : ''
    if (!stages.includes(stage)) return NextResponse.json({ error: 'Неизвестный этап' }, { status: 400 })
    const missing = missingForStage(stage, stages, deal)
    if (missing.length) return NextResponse.json({ error: missingMessage(missing), missing }, { status: 422 })
    patch = { stage, lost_at: null, lost_reason: null, won_at: stage === WON_STAGE ? now : null }
    toStage = stage
  }
  const fromStage = deal.lost_at ? 'Не реализовано' : deal.won_at ? WON_STAGE : deal.stage
  if (toStage === fromStage) return NextResponse.json({ ok: true, unchanged: true })

  const { data: upd, error } = await svc.from('deals')
    .update({ ...patch, stage_changed_at: now, updated_at: now }).eq('id', id).select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!upd?.length) return NextResponse.json({ error: 'Сделка не обновилась' }, { status: 409 })
  const { error: evErr } = await svc.from('deal_stage_events').insert({
    deal_id: id, from_stage: fromStage, to_stage: toStage, by_user: actor.userId, by_name: actor.name,
  })
  if (evErr) return NextResponse.json({ ok: true, warning: `Этап сменён, история не записалась: ${evErr.message}` })
  return NextResponse.json({ ok: true })
}
