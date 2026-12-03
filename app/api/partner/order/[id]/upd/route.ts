import { NextResponse } from 'next/server'
import { createClient as createServerClient } from '@/lib/supabase-server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { denyUnless, resolvePartnerMember } from '@/lib/partnerClient'
import { loadUpdIssued } from '@/lib/b2b/updRegistry'
import { logUpdDownload } from '@/lib/b2b/updDownloads'

// УПД в кабинете — любому партнёру своего заказа, без флага самообслуживания: документ
// уже выдан бухгалтером, партнёр получает ту же бумагу. Отдаём только снимок, сохранённый
// при выдаче (строки и цены документа, реквизиты сторон — себестоимости в нём нет).
// Черновика из заказа здесь нет: его номер не совпал бы с настоящим документом.

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const oid = Number(id)
  if (!oid) return NextResponse.json({ error: 'Плохой id' }, { status: 400 })

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })

  const svc = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const pm = await resolvePartnerMember<{ id: number }>(svc, user.id)
  if (!pm) return NextResponse.json({ error: 'Аккаунт не привязан' }, { status: 403 })
  const client = pm.client
  { const denied = denyUnless(pm.role, 'finance'); if (denied) return denied }

  const { data: order, error: oErr } = await svc.from('b2b_orders')
    .select('id,client_id,custom_number').eq('id', oid).maybeSingle()
  if (oErr) return NextResponse.json({ error: `Заказ не прочитан: ${oErr.message}` }, { status: 500 })
  if (!order || order.client_id !== client.id) return NextResponse.json({ error: 'Заказ не найден' }, { status: 404 })

  let updIssued
  try { updIssued = await loadUpdIssued(svc, oid) }
  catch (e) { return NextResponse.json({ error: `УПД не прочитан: ${e instanceof Error ? e.message : String(e)}` }, { status: 500 }) }

  // У4: документ ушёл заказчику — записываем, кто и когда его взял. Журнал внутренний,
  // клиенту не показывается; ошибку записи глотает logUpdDownload — выдачу она не трогает.
  if (updIssued?.id) {
    void logUpdDownload(svc, {
      updId: updIssued.id, orderId: oid, side: 'client', kind: 'open',
      userId: user.id, userName: user.email ?? null,
    })
  }

  return NextResponse.json({
    order: { id: order.id as number, custom_number: (order.custom_number as string | null) ?? null },
    updIssued,
  })
}

// Явное взятие: PDF скачан или документ отправлен на печать. Открытие страницы пишет GET,
// здесь — то, что человек действительно унёс файл.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const oid = Number((await params).id)
  if (!oid) return NextResponse.json({ error: 'Плохой id' }, { status: 400 })
  const body = await req.json().catch(() => ({})) as { kind?: unknown }
  const kind = body.kind === 'print' ? 'print' : 'pdf'

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  const svc = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const pm = await resolvePartnerMember<{ id: number }>(svc, user.id)
  if (!pm) return NextResponse.json({ error: 'Аккаунт не привязан' }, { status: 403 })
  { const denied = denyUnless(pm.role, 'finance'); if (denied) return denied }

  const { data: order } = await svc.from('b2b_orders').select('id, client_id').eq('id', oid).maybeSingle()
  if (!order || order.client_id !== pm.client.id) return NextResponse.json({ error: 'Заказ не найден' }, { status: 404 })

  let updIssued
  try { updIssued = await loadUpdIssued(svc, oid) } catch { updIssued = null }
  if (!updIssued?.id) return NextResponse.json({ ok: true, logged: false })
  await logUpdDownload(svc, {
    updId: updIssued.id, orderId: oid, side: 'client', kind,
    userId: user.id, userName: user.email ?? null,
  })
  return NextResponse.json({ ok: true, logged: true })
}
