import type { SupabaseClient } from '@supabase/supabase-js'
import { awayByItem, type ReceiveRow } from '@/lib/production/temperReceive'

// Сколько листов заказа физически на закалке — чтение для ворот перед упаковкой и отгрузкой.
// Живёт отдельно от маршрута закалки: спрашивают его другие маршруты (piece-mark,
// client-shipments), а тащить туда весь модуль закалки незачем.

type Row = ReceiveRow & { batch_id: number }

/** item_index → сколько листов ещё в печи (отправлено минус вернулось минус бой). */
export async function awayAtTempering(svc: SupabaseClient, orderId: number): Promise<Map<number, number>> {
  const { data: rawRows } = await svc.from('tempering_batch_items')
    .select('id, batch_id, order_id, item_index, line_key, layer, order_no, material, qty, returned_qty, broken_qty')
    .eq('order_id', orderId)
  const rows = (rawRows ?? []) as Row[]
  if (rows.length === 0) return new Map()

  const { data: rawHeads } = await svc.from('tempering_batches')
    .select('id, status')
    .in('id', [...new Set(rows.map(r => r.batch_id))])
  const sent = new Set(((rawHeads ?? []) as { id: number; status: string }[]).filter(h => h.status === 'sent').map(h => h.id))

  return awayByItem(rows, id => sent.has(id), r => (r as Row).batch_id)
}
