import { NextRequest, NextResponse } from 'next/server'
import { createClient as createServerClient } from '@/lib/supabase-server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { requireRole } from '@/lib/apiAuth'
import { mirrorOrderStages } from '@/lib/productionOrderMirror'
import { cascadePriorStages } from '@/lib/productionCascade'
import { consumeCutting, loadCascadedTasks } from '@/lib/production/consumeBridge'
import { actorName } from '@/lib/production/executor'
import { countStage, resolvePieces, piecesToUndo } from '@/lib/production/pieceMarks'
import { awayAtTempering } from '@/lib/production/temperAwayRead'
import { awayProblem } from '@/lib/production/temperReceive'
import { PRODUCTION_STAGES, stageLabel } from '@/lib/productionStages'

// Л1–Л4 — отметка этапа по физическим листам.
//
// POST { orderId, itemIndex, stageKey, piece? | count? }  — отметить
// POST { orderId, itemIndex, stageKey, undo: N, reason? } — погасить N последних
//
// Граница с прежним путём отметки (PATCH /api/production-tasks/[id]):
// частичная отметка меняет ТОЛЬКО production_piece_marks и производный счётчик.
// Побочные действия закрытого этапа — каскад предыдущих этапов, зеркало
// notes.detail_stages, order-level флаги, расход листа со склада — срабатывают
// на том же месте, что и раньше: когда этап пройден ЦЕЛИКОМ. Иначе склад списал бы
// лист 39 раз, а менеджер увидел бы «готово» на половине позиции.

const SHOP_ROLES = ['production', 'admin', 'ceo', 'buyer'] as const

export async function POST(req: NextRequest) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  const guard = await requireRole([...SHOP_ROLES])
  if (guard instanceof NextResponse) return guard

  const body = await req.json().catch(() => ({}))
  const orderId = Number(body.orderId)
  const itemIndex = Number(body.itemIndex)
  const stageKey = typeof body.stageKey === 'string' ? body.stageKey : ''
  if (!orderId || !Number.isInteger(itemIndex) || itemIndex < 0 || !stageKey) {
    return NextResponse.json({ error: 'orderId, itemIndex, stageKey обязательны' }, { status: 400 })
  }

  const svc = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

  const [{ data: task, error: tErr }, { data: prof }] = await Promise.all([
    svc.from('production_tasks')
      .select('id, order_id, item_index, stage_key, status, sequence_order, pieces_total, pieces_done, rework_count')
      .eq('order_id', orderId).eq('item_index', itemIndex).eq('stage_key', stageKey)
      .maybeSingle(),
    supabase.from('users').select('name').eq('id', user.id).maybeSingle(),
  ])
  if (tErr) return NextResponse.json({ error: tErr.message }, { status: 500 })
  if (!task) return NextResponse.json({ error: 'Этап у этой позиции не заведён' }, { status: 404 })

  const actor = { id: user.id, name: actorName((prof as { name: string | null } | null)?.name, user.email) }
  const total = Math.max(1, task.pieces_total ?? 1)
  const now = new Date().toISOString()

  const { data: live } = await svc.from('production_piece_marks')
    .select('piece')
    .eq('order_id', orderId).eq('item_index', itemIndex).eq('stage_key', stageKey)
    .is('undone_at', null)
  const taken = (live ?? []).map(r => Number((r as { piece: number }).piece))

  // ── Откат ──────────────────────────────────────────────────────────────────
  const undo = body.undo != null ? Number(body.undo) : null
  if (undo != null) {
    if (!Number.isFinite(undo) || undo < 1) return NextResponse.json({ error: 'undo ≥ 1' }, { status: 400 })
    if (taken.length === 0) return NextResponse.json({ error: 'Отмечать нечего — ни одного листа' }, { status: 409 })
    const pieces = piecesToUndo(taken, undo)
    const { error } = await svc.from('production_piece_marks')
      .update({ undone_at: now, undone_by: user.id, undone_by_name: actor.name, undone_reason: typeof body.reason === 'string' ? body.reason : null })
      .eq('order_id', orderId).eq('item_index', itemIndex).eq('stage_key', stageKey)
      .is('undone_at', null).in('piece', pieces)
      .select('id')
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    const count = countStage(total, taken.length - pieces.length)
    return NextResponse.json({ ok: true, undone: pieces, ...count })
  }

  // ── Ворота: лист в печи за 30 км упаковать нельзя ──────────────────────────
  // Этапы ПОСЛЕ закалки не отмечаются на листах, которые ещё не вернулись. Раньше
  // «упаковано 39 из 39» можно было поставить, пока 19 листов лежали у подрядчика:
  // заказ считался готовым, а стекла в цеху не было.
  const afterTempering = PRODUCTION_STAGES.findIndex(s => s.key === stageKey) > PRODUCTION_STAGES.findIndex(s => s.key === 'tempering')
  if (afterTempering) {
    const away = (await awayAtTempering(svc, orderId)).get(itemIndex) ?? 0
    const want = taken.length + Math.max(1, Number(body.count ?? 1) || 1)
    const problem = awayProblem(stageLabel(stageKey), away, total, want)
    if (problem) return NextResponse.json({ error: problem, away }, { status: 409 })
  }

  // ── Отметка ────────────────────────────────────────────────────────────────
  const r = resolvePieces({
    total, taken,
    piece: body.piece != null ? Number(body.piece) : null,
    count: body.count != null ? Number(body.count) : 1,
  })
  if (r.alreadyDone) {
    const count = countStage(total, taken.length)
    return NextResponse.json({ ok: true, already: true, marked: [], ...count })
  }
  if (r.pieces.length === 0) {
    return NextResponse.json({ error: `Лист вне позиции: в ней ${total} шт.` }, { status: 400 })
  }

  const source = body.piece != null ? 'scan' : (body.count != null && Number(body.count) > 1 ? 'manual' : (body.source === 'manual' ? 'manual' : 'scan'))
  const rows = r.pieces.map(piece => ({
    order_id: orderId, item_index: itemIndex, piece, stage_key: stageKey,
    marked_at: now, marked_by: user.id, marked_by_name: actor.name, source,
  }))

  const { error: iErr } = await svc.from('production_piece_marks').insert(rows).select('id')
  // Гонка двух сканов одного листа: частичный уникальный индекс отдаёт 23505 —
  // это не сбой, лист уже отмечен. Отвечаем текущим счётчиком.
  if (iErr && !String(iErr.code) .startsWith('23505')) {
    return NextResponse.json({ error: iErr.message }, { status: 500 })
  }

  const { count: liveNow } = await svc.from('production_piece_marks')
    .select('id', { count: 'exact', head: true })
    .eq('order_id', orderId).eq('item_index', itemIndex).eq('stage_key', stageKey)
    .is('undone_at', null)
  const done = liveNow ?? taken.length + r.pieces.length
  const count = countStage(total, done)

  // Этап закрылся целиком — ровно здесь срабатывает всё, что раньше делала кнопка
  // «Готово» на позиции. Раньше этого момента ни склад, ни менеджерские экраны
  // ничего не узнают: половина позиции — это не пройденный этап.
  let cascaded: string[] = []
  if (count.full) {
    cascaded = await cascadePriorStages(svc, orderId, itemIndex, task.sequence_order, now,
      { id: actor.id, name: actor.name, stage: stageKey })

    const item = String(itemIndex)
    const updates: { item: string; stage: string; entry: Record<string, unknown> }[] = [
      { item, stage: stageKey, entry: { status: 'done', updated_at: now, updated_by: user.id, updated_by_email: user.email ?? undefined } },
      ...cascaded.map(st => ({ item, stage: st, entry: { status: 'done', updated_at: now, updated_by: user.id, updated_by_email: user.email ?? undefined, auto: true } })),
    ]
    await svc.rpc('mark_detail_stages', { p_order_id: orderId, p_updates: updates })
    await mirrorOrderStages(svc, orderId)

    const by = { userId: user.id, name: actor.name ?? undefined }
    await consumeCutting(orderId, [{ item_index: itemIndex, stage_key: stageKey, rework_count: task.rework_count }], 'worker', by)
    const cascadedTasks = await loadCascadedTasks(svc, orderId, itemIndex, cascaded)
    await consumeCutting(orderId, cascadedTasks, 'cascade', by)
  }

  return NextResponse.json({ ok: true, marked: r.pieces, clamped: r.clamped, cascaded, ...count })
}
