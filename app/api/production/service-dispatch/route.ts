import { NextResponse } from 'next/server'
import { requirePageAccess } from '@/lib/apiAuth'
import { getSessionUser, isOwnerRole } from '@/lib/getRole'
import { hasB2BSalesScope } from '@/lib/b2bScope'
import type { UserPermissions } from '@/lib/permissions'
import { createServiceClient } from '@/lib/supabase-service'
import { mskDayKey } from '@/lib/time'
import { SERVICE_DISPATCH_PATH, SERVICE_DISPATCH_ROLES, parseDispatchDraft, parseDispatchResult } from '@/lib/serviceDispatch/model'

export const dynamic = 'force-dynamic'

const COLS = 'id,deal_id,order_no,assignee_id,contact,address,items,note,due_on,status,blocker,done_at'
const DONE_COLS = 'id,deal_id,order_no,assignee_id,items,due_on,done_at'
const STAFF = 'id,name,role,permissions,active'
type Staff = { id: string; name: string | null; role: string | null; permissions: UserPermissions | null; active: boolean | null }
const response = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
const denied = () => response({ error: 'Доступ запрещён' }, 403)
const failed = () => response({ error: 'Не удалось сохранить или загрузить сервисные отгрузки' }, 500)

// Match the existing production layout: scoped buyers only. Partners and
// inactive employees cannot receive records even if a stale assignment exists.
function canReceive(p: Staff) {
  return p.active !== false && (
    p.role === 'production' || p.role === 'manager' || (p.role === 'buyer' && hasB2BSalesScope(p.permissions))
  )
}

async function actor() {
  const role = await requirePageAccess(SERVICE_DISPATCH_PATH)
  if (role instanceof NextResponse) return role
  const user = await getSessionUser()
  if (!user) return response({ error: 'Нужно войти' }, 401)
  const svc = createServiceClient()
  const { data: row, error } = await svc.from('users').select(STAFF).eq('id', user.id).maybeSingle()
  if (error) return failed()
  const profile = row as Staff | null
  if (!profile || profile.active === false) return denied()
  const owner = isOwnerRole(role) && isOwnerRole(profile.role)
  if (!owner && !canReceive(profile)) return denied()
  return { svc, owner, userId: user.id }
}

export async function GET() {
  const a = await actor()
  if (a instanceof NextResponse) return a
  let q = a.svc.from('service_dispatch_tasks').select(COLS)
    .in('status', ['open', 'blocked']).order('due_on').order('id').limit(200)
  let history = a.svc.from('service_dispatch_tasks').select(DONE_COLS)
    .eq('status', 'done').order('done_at', { ascending: false }).limit(20)
  if (!a.owner) {
    q = q.eq('assignee_id', a.userId)
    history = history.eq('assignee_id', a.userId)
  }
  const [tasks, done] = await Promise.all([q, history])
  if (tasks.error || done.error) return failed()
  let staff: { id: string; name: string }[] = []
  if (a.owner) {
    const { data, error } = await a.svc.from('users').select(STAFF)
      .in('role', [...SERVICE_DISPATCH_ROLES]).or('active.is.null,active.eq.true').order('name')
    if (error) return failed()
    staff = ((data ?? []) as Staff[]).filter(canReceive).map(p => ({ id: p.id, name: p.name?.trim() || 'Без имени' }))
  }
  const now = Date.now()
  return response({
    tasks: tasks.data ?? [], done: done.data ?? [], staff, canCreate: a.owner,
    today: mskDayKey(now), tomorrow: mskDayKey(now + 86_400_000),
  })
}

export async function POST(req: Request) {
  const a = await actor()
  if (a instanceof NextResponse) return a
  if (!a.owner) return denied()
  const draft = parseDispatchDraft(await req.json().catch(() => null))
  if (typeof draft === 'string') return response({ error: draft }, 400)
  const [sale, employee] = await Promise.all([
    a.svc.from('deals').select('id,order_no,system_of_record,won_at,lost_at').eq('id', draft.deal_id).maybeSingle(),
    a.svc.from('users').select(STAFF).eq('id', draft.assignee_id).maybeSingle(),
  ])
  if (sale.error || employee.error) return failed()
  const deal = sale.data
  if (!deal || deal.system_of_record !== 'app' || !deal.won_at || deal.lost_at) {
    return response({ error: 'Укажите успешно закрытую сделку M‑Glass CRM' }, 409)
  }
  if (!employee.data || !canReceive(employee.data as Staff)) {
    return response({ error: 'Этот сотрудник не может открыть отгрузку' }, 409)
  }
  const task = await a.svc.from('service_dispatch_tasks')
    .insert({ ...draft, order_no: deal.order_no ?? null, created_by: a.userId })
    .select('id').single()
  if (task.error?.code === '23505') {
    // Network retry: check own previous create; never overwrite existing work.
    const existing = await a.svc.from('service_dispatch_tasks').select('id,deal_id,assignee_id')
      .eq('id', draft.id).eq('created_by', a.userId).maybeSingle()
    if (existing.error) return failed()
    if (existing.data?.deal_id === draft.deal_id && existing.data?.assignee_id === draft.assignee_id) {
      return response({ id: existing.data.id, alreadySaved: true })
    }
    return response({ error: 'Этот номер уже занят. Обновите список поручений.' }, 409)
  }
  if (task.error || !task.data) return failed()
  return response({ id: task.data.id }, 201)
}

export async function PATCH(req: Request) {
  const a = await actor()
  if (a instanceof NextResponse) return a
  if (a.owner) return denied()
  const result = parseDispatchResult(await req.json().catch(() => null))
  if (typeof result === 'string') return response({ error: result }, 400)
  const now = new Date().toISOString()
  const { data, error } = await a.svc.from('service_dispatch_tasks').update({
    status: result.status, blocker: result.blocker, updated_at: now, done_at: result.status === 'done' ? now : null,
  }).eq('id', result.id).eq('assignee_id', a.userId).in('status', ['open', 'blocked']).select('id').maybeSingle()
  if (error) return failed()
  if (!data) return response({ error: 'Поручение не найдено или уже закрыто' }, 404)
  return response({ ok: true })
}
