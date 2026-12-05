import { NextRequest, NextResponse } from 'next/server'
import { requirePageAccess } from '@/lib/apiAuth'
import { createServiceClient } from '@/lib/supabase-service'
import { isLaunched, isShipped, orderDeadline, type TodayOrder } from '@/lib/b2b/todayPriorities'
import { orderHidden } from '@/lib/production/clientShipments'
import { queuePlace, type QueueOrder } from '@/lib/production/cuttingQueue'

// Место заказа в очереди на резку — для маршрутного листа. Очередь считает сервер:
// на клиенте пришлось бы тянуть все заказы в работе, а их тысячи.
//
// В очереди — запущенные, не отгруженные и не скрытые заказы, у которых резка ещё не
// закрыта хотя бы по одной позиции.

const PAGE = '/production-app/orders'

type Row = TodayOrder & { id: number; notes: string | null; created_at: string; launched_at: string | null; archived_at: string | null }

export async function GET(req: NextRequest) {
  const guard = await requirePageAccess(PAGE)
  if (guard instanceof NextResponse) return guard

  const orderId = Number(req.nextUrl.searchParams.get('orderId'))
  if (!orderId) return NextResponse.json({ error: 'orderId обязателен' }, { status: 400 })

  const svc = createServiceClient()

  // Заказы с незакрытой резкой — по задачам цеха, а не по JSON прогресса: задачи и есть
  // очередь, и именно они двигаются при отметке.
  const { data: openTasks, error: tErr } = await svc
    .from('production_tasks')
    .select('order_id')
    .eq('stage_key', 'cutting')
    .neq('status', 'done')
  if (tErr) return NextResponse.json({ error: tErr.message }, { status: 500 })

  const ids = [...new Set((openTasks ?? []).map(t => Number((t as { order_id: number }).order_id)))]
  if (ids.length === 0) return NextResponse.json({ place: null })

  const { data: rows, error: oErr } = await svc
    .from('b2b_orders')
    .select('id, notes, created_at, launched_at, archived_at')
    .in('id', ids)
  if (oErr) return NextResponse.json({ error: oErr.message }, { status: 500 })

  const queue: QueueOrder[] = []
  for (const r of (rows ?? []) as Row[]) {
    let n: Record<string, unknown> = {}
    try { const p = r.notes ? JSON.parse(r.notes) : null; if (p && typeof p === 'object') n = p as Record<string, unknown> } catch { /* ignore */ }
    if (orderHidden(r.archived_at, n as never)) continue
    if (isShipped(n as never)) continue
    if (!isLaunched(r as never, n as never)) continue
    const d = orderDeadline(r as never, n as never)
    queue.push({
      id: r.id,
      deadlineMs: d instanceof Date && !Number.isNaN(d.getTime()) ? d.getTime() : null,
      urgent: n.urgent === true,
    })
  }

  return NextResponse.json({ place: queuePlace(queue, orderId) })
}
