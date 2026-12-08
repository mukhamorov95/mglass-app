import { NextResponse } from 'next/server'
import { requireCrmActor, type CrmActor } from '@/lib/crm/crmActor'
import { isOwnerRole } from '@/lib/getRole'
import { createServiceClient } from '@/lib/supabase-service'

// Шаблоны ответов (CRM 20.9). Общие правят владелец и РОП, личные — сам сотрудник.
// Таблица закрыта для ролей входа; service-role — только после requireCrmActor.
const canShared = (a: CrmActor) => isOwnerRole(a.role) || a.role === 'commercial'
type Row = { id: number; text: string; owner_user_id: string | null; sort: number }

async function list(a: CrmActor) {
  const { data, error } = await createServiceClient().from('crm_reply_templates')
    .select('id, text, owner_user_id, sort')
    .or(`owner_user_id.is.null,owner_user_id.eq.${a.userId}`)
    .order('owner_user_id', { ascending: true, nullsFirst: true }).order('sort').order('id')
  if (error) throw new Error(error.message)
  return ((data ?? []) as Row[]).map(r => ({ id: r.id, text: r.text, shared: r.owner_user_id == null, mine: r.owner_user_id === a.userId }))
}

export async function GET() {
  const a = await requireCrmActor()
  if (a instanceof NextResponse) return a
  try {
    return NextResponse.json({ templates: await list(a), canShared: canShared(a), me: a.name }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }) }
}

const clean = (t: unknown) => typeof t === 'string' ? t.trim().slice(0, 1000) : ''

export async function POST(req: Request) {
  const a = await requireCrmActor()
  if (a instanceof NextResponse) return a
  const b = await req.json().catch(() => ({})) as { text?: string; shared?: boolean }
  const text = clean(b.text)
  if (!text) return NextResponse.json({ error: 'Пустой шаблон' }, { status: 400 })
  if (b.shared && !canShared(a)) return NextResponse.json({ error: 'Общие шаблоны правит РОП' }, { status: 403 })
  const { error } = await createServiceClient().from('crm_reply_templates')
    .insert({ text, owner_user_id: b.shared ? null : a.userId, sort: 100, created_by: a.userId })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ templates: await list(a) })
}

async function guardRow(a: CrmActor, id: number) {
  const { data } = await createServiceClient().from('crm_reply_templates').select('owner_user_id').eq('id', id).maybeSingle()
  const row = data as { owner_user_id: string | null } | null
  if (!row) return NextResponse.json({ error: 'Шаблон не найден' }, { status: 404 })
  if (row.owner_user_id == null ? !canShared(a) : row.owner_user_id !== a.userId) return NextResponse.json({ error: 'Этот шаблон править нельзя' }, { status: 403 })
  return null
}

export async function PATCH(req: Request) {
  const a = await requireCrmActor()
  if (a instanceof NextResponse) return a
  const b = await req.json().catch(() => ({})) as { id?: number; text?: string }
  const id = Number(b.id), text = clean(b.text)
  if (!id || !text) return NextResponse.json({ error: 'Нужны id и текст' }, { status: 400 })
  const g = await guardRow(a, id); if (g) return g
  const { error } = await createServiceClient().from('crm_reply_templates').update({ text, updated_at: new Date().toISOString() }).eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ templates: await list(a) })
}

export async function DELETE(req: Request) {
  const a = await requireCrmActor()
  if (a instanceof NextResponse) return a
  const id = Number(new URL(req.url).searchParams.get('id'))
  if (!id) return NextResponse.json({ error: 'Нужен id' }, { status: 400 })
  const g = await guardRow(a, id); if (g) return g
  const { error } = await createServiceClient().from('crm_reply_templates').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ templates: await list(a) })
}
