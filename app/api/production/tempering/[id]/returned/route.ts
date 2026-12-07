import { NextResponse } from 'next/server'
import { requirePageAccess } from '@/lib/apiAuth'
import { createServiceClient } from '@/lib/supabase-service'

// Что вернулось из печи по этому листу — для перепечатки наклеек.
// Таблицы закрыты RLS, поэтому читаем здесь, после проверки доступа к разделу закалки.

const PAGE = '/production-app/tempering'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requirePageAccess(PAGE)
  if (guard instanceof NextResponse) return guard

  const { id } = await params
  const batchId = Number(id)
  if (!batchId) return NextResponse.json({ error: 'Неверный id листа' }, { status: 400 })

  const svc = createServiceClient()
  const [{ data: head }, { data: rows, error }] = await Promise.all([
    svc.from('tempering_batches').select('id, batch_date, status').eq('id', batchId).maybeSingle(),
    svc.from('tempering_batch_items')
      .select('order_id, order_no, item_index, material, thickness, width, height, qty, returned_qty, broken_qty')
      .eq('batch_id', batchId)
      .gt('returned_qty', 0),
  ])
  if (!head) return NextResponse.json({ error: 'Лист не найден' }, { status: 404 })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const h = head as { id: number; batch_date: string; status: string }
  return NextResponse.json({ id: h.id, batch_date: h.batch_date, status: h.status, rows: rows ?? [] })
}
