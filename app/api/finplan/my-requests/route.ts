import { NextRequest, NextResponse } from 'next/server'
import { getRole, getSessionUser } from '@/lib/getRole'
import { createServiceClient } from '@/lib/supabase-service'
import { FIN_ROLES } from '@/lib/accounting/roles'
import { notifyUser } from '@/lib/b2b/notifyManager'
import { notifyAccountants } from '@/lib/accounting/notifyAccountants'
import { appUrl } from '@/lib/appUrl'
import { buildDraft, managerPatch, cancelPatch, decisionMessage, NO_INTAKE_ROLES, type Me, type Approver, type IntakeReq } from '@/lib/finplan/intake'

export const runtime = 'nodejs'

// ФП Ф4б: «Мои заявки» любого сотрудника. Сервер (service role) пускает только
// своё: автор видит свои заявки, руководитель — назначенные ему. Финансовые
// поля (фонд, решение комитета) отсюда не меняются. Уведомления — сотрудникам
// в Telegram, best effort; партнёрам отсюда ничего не уходит.

const COLS = 'id,unit,fund_id,subfund_id,amount,approved_amount,counterparty,method,comment,desired_date,justification,delay_impact,status,week_end,decision,closed_at,created_by,created_by_name,created_at,approver_id,approver_name,manager_by,manager_at,manager_comment'
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' })
const rub = (n: number) => Math.round(n).toLocaleString('ru-RU') + ' ₽'

async function me(): Promise<Me | NextResponse> {
  const [user, role] = await Promise.all([getSessionUser(), getRole()])
  if (!user || !role) return NextResponse.json({ error: 'Нужен вход' }, { status: 401 })
  if ((NO_INTAKE_ROLES as readonly string[]).includes(role)) return NextResponse.json({ error: 'Нет доступа' }, { status: 403 })
  const { data } = await createServiceClient().from('users').select('name,email').eq('id', user.id).maybeSingle()
  const u = data as { name?: string | null; email?: string | null } | null
  return { id: user.id, role, name: u?.name || u?.email || user.email || 'сотрудник' }
}

export async function GET() {
  const m = await me()
  if (m instanceof NextResponse) return m
  const svc = createServiceClient()
  const [mine, toApprove, people] = await Promise.all([
    svc.from('payment_requests').select(COLS).eq('created_by', m.id).order('id', { ascending: false }).limit(100),
    svc.from('payment_requests').select(COLS).eq('approver_id', m.id).neq('created_by', m.id).order('id', { ascending: false }).limit(100),
    svc.from('users').select('id,name,role,active').neq('role', 'partner').order('name'),
  ])
  for (const x of [mine, toApprove, people]) if (x.error) return NextResponse.json({ error: x.error.message }, { status: 500 })
  const approvers = ((people.data ?? []) as Approver[]).filter(p => p.active !== false && p.id !== m.id && p.name)
    .map(p => ({ id: p.id, name: p.name, role: p.role }))
  return NextResponse.json({ me: { id: m.id, role: m.role, name: m.name }, mine: mine.data, toApprove: toApprove.data, approvers })
}

export async function POST(req: NextRequest) {
  const m = await me()
  if (m instanceof NextResponse) return m
  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  const svc = createServiceClient()
  const action = body.action

  if (action === 'create') {
    let approver: Approver | null = null
    if (typeof body.approver_id === 'string' && body.approver_id) {
      const { data } = await svc.from('users').select('id,name,role,active').eq('id', body.approver_id).maybeSingle()
      approver = (data as Approver | null) ?? null
    }
    const d = buildDraft(body, m, approver, today())
    if (!d.ok) return NextResponse.json({ error: d.error }, { status: 400 })
    const { data, error } = await svc.from('payment_requests').insert(d.row).select('id').single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    const id = (data as { id: number }).id
    const amount = Number(d.row.amount)
    const notified = d.notifyApprover
      ? await notifyUser(approver?.id, `${m.name} просит согласовать заявку #${id} на ${rub(amount)}: ${d.row.justification}`, [[{ text: 'Открыть заявку', url: appUrl('/requests') }]])
      : await notifyAccountants(svc, `Заявка #${id} на ${rub(amount)} от ${m.name} — разнести по фонду`, [[{ text: 'Заявки', url: appUrl('/accounting') }]]).then(x => x.sent > 0).catch(() => false)
    return NextResponse.json({ ok: true, id, notified })
  }

  const id = Number(body.id)
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'id заявки' }, { status: 400 })
  const { data: cur, error: ce } = await svc.from('payment_requests').select(COLS).eq('id', id).maybeSingle()
  if (ce) return NextResponse.json({ error: ce.message }, { status: 500 })
  if (!cur) return NextResponse.json({ error: 'Заявка не найдена' }, { status: 404 })
  const r = cur as unknown as IntakeReq & { amount: number; counterparty: string | null; approved_amount: number | null; approver_name: string | null; week_end: string | null; manager_comment: string | null; created_by_name: string | null; justification: string | null }

  if (action === 'decide') {
    const p = managerPatch(r, m, body.ok === true, typeof body.comment === 'string' ? body.comment : '', today())
    if (!p.ok) return NextResponse.json({ error: p.error }, { status: p.status })
    const { data, error } = await svc.from('payment_requests').update(p.patch).eq('id', id).eq('status', 'manager').select('id')
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!data?.length) return NextResponse.json({ error: 'Заявка уже не ждёт согласования' }, { status: 409 })
    if (body.ok === true) {
      await notifyAccountants(svc, `Заявка #${id} на ${rub(Number(r.amount))} (${r.created_by_name ?? ''}) согласована: ${m.name}. Разнести по фонду`, [[{ text: 'Заявки', url: appUrl('/accounting') }]]).catch(() => null)
    } else {
      await notifyUser(r.created_by, `Заявка #${id} на ${rub(Number(r.amount))}: ${m.name} отказал — ${p.patch.manager_comment}`, [[{ text: 'Мои заявки', url: appUrl('/requests') }]])
    }
    return NextResponse.json({ ok: true })
  }

  if (action === 'cancel') {
    const p = cancelPatch(r, m)
    if (!p.ok) return NextResponse.json({ error: p.error }, { status: p.status })
    const { data, error } = await svc.from('payment_requests').update(p.patch).eq('id', id).eq('status', r.status).is('decision', null).select('id')
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!data?.length) return NextResponse.json({ error: 'Заявка изменилась — обновите страницу' }, { status: 409 })
    return NextResponse.json({ ok: true })
  }

  // Финконтур после решения комитета или оплаты: сообщение автору. Текст —
  // из базы, не из запроса.
  if (action === 'notify') {
    if (!(FIN_ROLES as readonly string[]).includes(m.role)) return NextResponse.json({ error: 'Нет доступа' }, { status: 403 })
    const text = decisionMessage(r)
    if (!text || r.created_by === m.id) return NextResponse.json({ ok: true, sent: false })
    const sent = await notifyUser(r.created_by, text, [[{ text: 'Мои заявки', url: appUrl('/requests') }]])
    return NextResponse.json({ ok: true, sent })
  }

  return NextResponse.json({ error: 'action: create | decide | cancel | notify' }, { status: 400 })
}
