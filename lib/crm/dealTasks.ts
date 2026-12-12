// CRM 10.1: задачи сделки и «Следующий шаг». Чистая часть: проверка ввода, быстрые сроки,
// какой шаг считается следующим и в каком он состоянии.

import type { TaskState } from '@/lib/crm/pipelineBoard'

export const TASK_KINDS = [
  { key: 'call', label: 'Позвонить' },
  { key: 'message', label: 'Написать' },
  { key: 'measure', label: 'Замер' },
  { key: 'meeting', label: 'Встреча' },
  { key: 'other', label: 'Другое' },
] as const
export type TaskKind = (typeof TASK_KINDS)[number]['key']

export type DealTask = {
  id: number
  deal_id: number
  title: string
  kind: TaskKind
  due_at: string
  assignee: string | null
  assignee_name: string | null
  done_at: string | null
  result: string | null
  created_by_name: string | null
  created_at: string
}

export type TaskInput = { title?: unknown; kind?: unknown; due_at?: unknown; assignee?: unknown }
export type NewTask = { title: string; kind: TaskKind; due_at: string; assignee: string | null }

const KINDS = new Set<string>(TASK_KINDS.map(k => k.key))
const MSK = 3 * 3600_000

export function kindLabel(k: string): string {
  return TASK_KINDS.find(x => x.key === k)?.label ?? 'Дело'
}

export function parseTask(b: TaskInput, now = Date.now()): { ok: true; task: NewTask } | { ok: false; error: string } {
  const kind = typeof b.kind === 'string' && KINDS.has(b.kind) ? (b.kind as TaskKind) : 'call'
  const title = (typeof b.title === 'string' ? b.title.trim().slice(0, 200) : '') || kindLabel(kind)
  const due = typeof b.due_at === 'string' ? Date.parse(b.due_at) : NaN
  if (!Number.isFinite(due)) return { ok: false, error: 'Укажите, когда' }
  if (due < now - 7 * 86_400_000) return { ok: false, error: 'Дата в прошлом больше чем на неделю — проверьте' }
  if (due > now + 366 * 86_400_000) return { ok: false, error: 'Дата дальше года — проверьте' }
  const assignee = typeof b.assignee === 'string' && b.assignee ? b.assignee : null
  return { ok: true, task: { title, kind, due_at: new Date(due).toISOString(), assignee } }
}

/** Значение поля datetime-local в московском времени, независимо от системной зоны. */
export function toMoscowDateTimeInput(iso: string): string {
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? new Date(ms + MSK).toISOString().slice(0, 16) : ''
}

export function parseMoscowDateTimeInput(value: string, now = Date.now()): { ok: true; at: string } | { ok: false; error: string } {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return { ok: false, error: 'Укажите дату и время' }
  const dueAt = `${value}:00+03:00`
  // Date.parse нормализует некоторые невозможные даты. Не переносим задачу на другой день молча.
  if (toMoscowDateTimeInput(dueAt) !== value) return { ok: false, error: 'Проверьте дату и время' }
  const parsed = parseTask({ due_at: dueAt }, now)
  return parsed.ok ? { ok: true, at: parsed.task.due_at } : parsed
}

/** Следующий шаг — ближайшая невыполненная задача. */
export function nextTask<T extends Pick<DealTask, 'due_at' | 'done_at'>>(tasks: T[]): T | null {
  return tasks.filter(t => !t.done_at).sort((a, b) => a.due_at.localeCompare(b.due_at))[0] ?? null
}

const mskDay = (ms: number) => new Date(ms + MSK).toISOString().slice(0, 10)

export function dueState(dueAt: string | null, now: number): TaskState {
  if (!dueAt) return 'none'
  const t = Date.parse(dueAt)
  if (t < now) return 'late'
  return mskDay(t) === mskDay(now) ? 'today' : 'future'
}

/** Быстрые сроки: «через час», «сегодня 17:00», «завтра 10:00», «через 3 дня 10:00», «через неделю». */
export function quickDue(now = Date.now()): { label: string; at: string }[] {
  const at = (dayOffset: number, h: number) => {
    const d = new Date(Date.parse(`${mskDay(now + dayOffset * 86_400_000)}T00:00:00+03:00`) + h * 3600_000)
    return d.toISOString()
  }
  const hourLater = new Date(Math.ceil((now + 3600_000) / 900_000) * 900_000).toISOString()
  const out = [{ label: 'Через час', at: hourLater }]
  const todayEvening = at(0, 17)
  if (Date.parse(todayEvening) > now + 30 * 60_000) out.push({ label: 'Сегодня 17:00', at: todayEvening })
  out.push({ label: 'Завтра 10:00', at: at(1, 10) }, { label: 'Через 3 дня', at: at(3, 10) }, { label: 'Через неделю', at: at(7, 10) })
  return out
}

export function fmtDue(iso: string, now = Date.now()): string {
  const t = Date.parse(iso)
  const day = mskDay(t)
  const time = new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' })
  if (day === mskDay(now)) return `сегодня ${time}`
  if (day === mskDay(now + 86_400_000)) return `завтра ${time}`
  if (day === mskDay(now - 86_400_000)) return `вчера ${time}`
  return `${new Date(t).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Moscow' })} ${time}`
}
