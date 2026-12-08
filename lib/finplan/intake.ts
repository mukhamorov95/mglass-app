// ФП Ф4б: заявка сотрудника. Цепочка: сотрудник → руководитель → финотдел
// (фонд, неделя) → комитет. Правила переходов — здесь, сервер только применяет.
import { finWeekOf } from '@/lib/finweek'

// Руководитель сам себе: владельцы и CFO подают сразу в финотдел.
export const SELF_APPROVED_ROLES = ['admin', 'ceo', 'cfo'] as const
// Кто не подаёт и не согласует: внешние.
export const NO_INTAKE_ROLES = ['partner'] as const

export type Me = { id: string; role: string; name: string }
export type Approver = { id: string; name: string; role: string; active: boolean | null }

export type DraftIn = {
  unit?: unknown; amount?: unknown; counterparty?: unknown; justification?: unknown
  delay_impact?: unknown; desired_date?: unknown; comment?: unknown; method?: unknown; approver_id?: unknown
}

const str = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const DAY = /^\d{4}-\d{2}-\d{2}$/
export const METHODS = ['Безнал', 'Наличные', 'Карта'] as const

export function buildDraft(d: DraftIn, me: Me, approver: Approver | null, today: string):
  { ok: true; row: Record<string, unknown>; notifyApprover: boolean } | { ok: false; error: string } {
  if ((NO_INTAKE_ROLES as readonly string[]).includes(me.role)) return { ok: false, error: 'Заявки подают сотрудники' }
  const amount = Math.round(Number(typeof d.amount === 'string' ? d.amount.replace(/\s/g, '').replace(',', '.') : d.amount) * 100) / 100
  if (!(amount > 0) || amount > 100_000_000) return { ok: false, error: 'Сумма — число больше нуля' }
  const justification = str(d.justification, 1000)
  if (justification.length < 5) return { ok: false, error: 'Напишите, на что и зачем нужны деньги' }
  const desired = str(d.desired_date, 10)
  if (desired && (!DAY.test(desired) || desired < today)) return { ok: false, error: 'Дата оплаты — сегодня или позже' }
  const method = (METHODS as readonly string[]).includes(str(d.method)) ? str(d.method) : 'Безнал'
  const self = (SELF_APPROVED_ROLES as readonly string[]).includes(me.role)
  if (!self) {
    if (!approver) return { ok: false, error: 'Выберите руководителя, который согласует' }
    if (approver.id === me.id) return { ok: false, error: 'Свою заявку согласует другой человек' }
    if (approver.active === false || (NO_INTAKE_ROLES as readonly string[]).includes(approver.role)) return { ok: false, error: 'Этот человек не может согласовать' }
  }
  const now = new Date().toISOString()
  return {
    ok: true,
    notifyApprover: !self,
    row: {
      unit: d.unit === 'ip' ? 'ip' : 'ooo', fund_id: null, subfund_id: null, amount, method,
      counterparty: str(d.counterparty, 200) || null, justification,
      delay_impact: str(d.delay_impact, 1000) || null, comment: str(d.comment, 1000) || null,
      desired_date: desired || null,
      created_by: me.id, created_by_name: me.name,
      ...(self
        ? { status: 'pending', week_end: finWeekOf(today).end, approver_id: me.id, approver_name: me.name, manager_by: me.name, manager_at: now }
        : { status: 'manager', week_end: null, approver_id: approver!.id, approver_name: approver!.name }),
    },
  }
}

export type IntakeReq = { id: number; status: string; approver_id: string | null; created_by: string | null; fund_id: number | null; decision: string | null }

// Руководитель: согласовал → в финотдел на неделю сегодняшней среды; отклонил — с причиной.
export function managerPatch(r: IntakeReq, me: Me, ok: boolean, comment: string, today: string):
  { ok: true; patch: Record<string, unknown> } | { ok: false; error: string; status: number } {
  if (r.approver_id !== me.id) return { ok: false, error: 'Заявку согласует другой руководитель', status: 403 }
  if (r.status !== 'manager') return { ok: false, error: 'Заявка уже не ждёт согласования', status: 409 }
  const c = comment.trim().slice(0, 1000)
  if (!ok && c.length < 3) return { ok: false, error: 'Напишите причину отказа', status: 400 }
  const now = new Date().toISOString()
  return {
    ok: true,
    patch: {
      status: ok ? 'pending' : 'rejected', week_end: ok ? finWeekOf(today).end : null,
      manager_by: me.name, manager_at: now, manager_comment: c || null,
      status_changed_at: now, status_changed_by: me.name, updated_at: now,
    },
  }
}

// Автор отменяет, пока решения комитета нет.
export function cancelPatch(r: IntakeReq, me: Me): { ok: true; patch: Record<string, unknown> } | { ok: false; error: string; status: number } {
  if (r.created_by !== me.id) return { ok: false, error: 'Отменить может только автор', status: 403 }
  if (!['manager', 'pending', 'rework'].includes(r.status) || r.decision) return { ok: false, error: 'По заявке уже есть решение — отменить нельзя', status: 409 }
  const now = new Date().toISOString()
  return { ok: true, patch: { status: 'cancelled', status_changed_at: now, status_changed_by: me.name, updated_at: now } }
}

// Где заявка сейчас — словами для автора.
export function stageText(r: { status: string; fund_id: number | null; approver_name: string | null; week_end: string | null; manager_comment?: string | null; closed_at?: string | null }): string {
  const wk = r.week_end ? ` (неделя до ср ${r.week_end.slice(8, 10)}.${r.week_end.slice(5, 7)})` : ''
  switch (r.status) {
    case 'manager': return `ждёт согласования: ${r.approver_name ?? 'руководитель'}`
    case 'rejected': return `руководитель отказал${r.manager_comment ? `: ${r.manager_comment}` : ''}`
    case 'pending': return r.fund_id == null ? `согласовано, финотдел разносит по фонду${wk}` : `на комитете${wk}`
    case 'approved': return `одобрена комитетом${wk}`
    case 'rework': return 'комитет вернул на доработку'
    case 'postponed': return 'перенесена на следующую неделю'
    case 'paid': return r.closed_at ? 'закрыта' : 'оплачена'
    case 'cancelled': return 'отменена'
    default: return r.status
  }
}

// Сообщение автору о решении — только для конечных решений.
export function decisionMessage(r: { id: number; amount: number; counterparty: string | null; status: string; approved_amount: number | null; manager_comment?: string | null; fund_id: number | null; approver_name: string | null; week_end: string | null }): string | null {
  const rub = (n: number) => Math.round(n).toLocaleString('ru-RU') + ' ₽'
  const head = `Заявка #${r.id} на ${rub(Number(r.amount))}${r.counterparty ? ` (${r.counterparty})` : ''}`
  if (!['rejected', 'approved', 'rework', 'postponed', 'paid'].includes(r.status)) return null
  if (r.status === 'approved' && r.approved_amount != null && Number(r.approved_amount) < Number(r.amount)) return `${head}: одобрена частично — ${rub(Number(r.approved_amount))}`
  return `${head}: ${stageText(r)}`
}
