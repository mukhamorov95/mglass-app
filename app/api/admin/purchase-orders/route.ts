import { NextRequest, NextResponse } from 'next/server'
import { createClient as createServerClient } from '@/lib/supabase-server'
import { createClient as svc } from '@supabase/supabase-js'
import { requireRole } from '@/lib/apiAuth'

const ALLOWED = ['admin', 'ceo', 'buyer'] as const

function service() {
  return svc(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
}

async function auth() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  return user
}

export async function GET(req: NextRequest) {
  const user = await auth()
  if (!user) return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  // Закупочные цены — себестоимость: читать могут те же, кто пишет (раньше — любая сессия, вкл. партнёра).
  const guard = await requireRole([...ALLOWED])
  if (guard instanceof NextResponse) return guard
  const receiptFor = req.nextUrl.searchParams.get('receiptFor')
  if (receiptFor !== null) {
    if (!/^[1-9]\d{0,14}$/.test(receiptFor)) {
      return NextResponse.json({ error: 'Некорректный номер закупки' }, { status: 400 })
    }
    // Индекс по типу и номеру документа; одного движения достаточно лишь для
    // признака наличия связанного прихода, но не для статуса полной приёмки.
    const { data, error } = await service().from('inventory_moves').select('id')
      .eq('doc_type', 'purchase_order').eq('doc_id', receiptFor)
      .eq('reason', 'purchase').gt('qty', 0).limit(1)
    if (error) return NextResponse.json({ error: 'Не удалось проверить приход на склад' }, { status: 500 })
    return NextResponse.json({ hasLinkedReceipt: (data?.length ?? 0) > 0 })
  }
  const { data, error } = await service()
    .from('purchase_orders')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data ?? [])
}

export async function POST(req: NextRequest) {
  const user = await auth()
  if (!user) return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  const guard = await requireRole([...ALLOWED])
  if (guard instanceof NextResponse) return guard
  const body = await req.json()
  const { data, error } = await service().from('purchase_orders').insert(body).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data)
}

export async function PATCH(req: NextRequest) {
  const user = await auth()
  if (!user) return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  const guard = await requireRole([...ALLOWED])
  if (guard instanceof NextResponse) return guard
  const { id, ...fields } = await req.json()
  if (!id) return NextResponse.json({ error: 'Нужен id' }, { status: 400 })
  fields.updated_at = new Date().toISOString()
  const { error } = await service().from('purchase_orders').update(fields).eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: NextRequest) {
  const user = await auth()
  if (!user) return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  const guard = await requireRole([...ALLOWED])
  if (guard instanceof NextResponse) return guard
  const { id } = await req.json()
  if (!id) return NextResponse.json({ error: 'Нужен id' }, { status: 400 })
  const { error } = await service().from('purchase_orders').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
