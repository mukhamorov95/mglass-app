// Исполнитель очереди задач владельца на сервере: облачная сессия Claude раз в час берёт
// задачу через коннектор и закрывает её отчётом. Раньше это делал скрипт на ноутбуке
// владельца (scripts/owner-tasks.mjs) — очередь стояла, когда ноутбук был закрыт.
// Удаления нет; задачу нельзя «перехватить» у другого исполнителя.

import { createServiceClient } from '@/lib/supabase-service'
import { sendMessage, notifyAdmins } from '@/lib/telegram'
import { CLOUD_WORKER_ID, CLOUD_WORKER_TTL_MIN, heartbeat } from '@/lib/ownerTasks/worker'
import { ToolInputError } from './errors'
import type { ToolDef } from './tools'

const TASK_COLS = 'id, title, raw_text, details, category, priority, source, status, result_note, claimed_by, claimed_at, created_at, created_by'
export const OUTCOMES = ['done', 'cancelled', 'needs_owner'] as const
export type Outcome = typeof OUTCOMES[number]
/** Задача ждёт рук владельца: остаётся «в работе», но у владельца — облачный исполнитель её не берёт снова. */
export const OWNER_HANDOFF = 'owner'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function finishPatch(outcome: Outcome, note: string, nowIso: string): Record<string, unknown> {
  if (outcome === 'needs_owner') return { status: 'in_progress', claimed_by: OWNER_HANDOFF, result_note: note, updated_at: nowIso }
  return { status: outcome, result_note: note, updated_at: nowIso }
}

export function finishText(t: { id: number; title: string | null }, outcome: Outcome, note: string): string {
  const head = outcome === 'done' ? '✅ <b>Задача #%ID выполнена</b>'
    : outcome === 'cancelled' ? '⚪️ <b>Задача #%ID снята</b>'
    : '✋ <b>Задача #%ID ждёт вас</b>'
  return [head.replace('%ID', String(t.id)), t.title ? esc(t.title) : '', '', esc(note)].filter((l, i) => i !== 1 || l).join('\n')
}

async function notifyCreator(createdBy: string | null, text: string) {
  if (!process.env.TELEGRAM_BOT_TOKEN) return
  const db = createServiceClient()
  if (createdBy) {
    const { data } = await db.from('telegram_users').select('telegram_id').eq('user_id', createdBy).maybeSingle()
    const tid = (data as { telegram_id?: number } | null)?.telegram_id
    if (tid) { await sendMessage(tid, text).catch(() => null); return }
  }
  await notifyAdmins(text).catch(() => null)
}

export const OWNER_TASK_TOOLS: ToolDef[] = [
  {
    name: 'claim_owner_task',
    title: 'Взять задачу владельца в работу',
    description: 'Для исполнителя очереди: отметиться живым и атомарно взять следующую задачу (high первыми) или конкретную по id, если она ещё в очереди. Пустая очередь — task: null.',
    inputSchema: { type: 'object', properties: { id: { type: 'number', description: 'Взять конкретную задачу (только если она в очереди)' } } },
    readOnly: false,
    async run(a, who) {
      const db = createServiceClient({ actor: who.userId })
      await heartbeat(db, CLOUD_WORKER_ID, CLOUD_WORKER_TTL_MIN, 'облачная сессия Claude')
      if (a.id != null) {
        const id = Number(a.id)
        if (!Number.isInteger(id) || id <= 0) throw new ToolInputError('id: номер задачи')
        const now = new Date().toISOString()
        const { data, error } = await db.from('owner_tasks')
          .update({ status: 'in_progress', claimed_by: CLOUD_WORKER_ID, claimed_at: now, updated_at: now })
          .eq('id', id).eq('status', 'queued').select(TASK_COLS)
        if (error) throw new Error(error.message)
        if (!data?.length) throw new ToolInputError(`#${id} уже взята или не в очереди`)
        return { task: data[0] }
      }
      const { data, error } = await db.rpc('claim_next_owner_task', { p_worker: CLOUD_WORKER_ID })
      if (error) throw new Error(error.message)
      const t = (Array.isArray(data) ? data[0] : data) as { id?: number } | null
      if (!t?.id) return { task: null, note: 'Очередь пуста' }
      const { data: full } = await db.from('owner_tasks').select(TASK_COLS).eq('id', t.id).single()
      return { task: full ?? t }
    },
  },
  {
    name: 'finish_owner_task',
    title: 'Закрыть задачу владельца',
    description: 'Для исполнителя очереди: закрыть взятую задачу отчётом. outcome: done — сделано (в note что сделано и ссылка на PR), cancelled — снята (почему), needs_owner — нужны руки владельца (в note короткая инструкция, что ему сделать). Владелец получает отчёт в Telegram.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number' },
        outcome: { type: 'string', enum: [...OUTCOMES] },
        note: { type: 'string', description: 'Отчёт владельцу по-русски, коротко' },
      },
      required: ['id', 'outcome', 'note'],
    },
    readOnly: false,
    async run(a, who) {
      const id = Number(a.id)
      if (!Number.isInteger(id) || id <= 0) throw new ToolInputError('id: номер задачи')
      const outcome = a.outcome as Outcome
      if (!OUTCOMES.includes(outcome)) throw new ToolInputError(`outcome: ${OUTCOMES.join(' | ')}`)
      const note = typeof a.note === 'string' ? a.note.trim().slice(0, 4000) : ''
      if (!note) throw new ToolInputError('Нужен отчёт (note)')
      const db = createServiceClient({ actor: who.userId })
      const { data, error } = await db.from('owner_tasks')
        .update(finishPatch(outcome, note, new Date().toISOString()))
        .eq('id', id).eq('status', 'in_progress').select('id, title, status, created_by')
      if (error) throw new Error(error.message)
      const t = data?.[0] as { id: number; title: string | null; status: string; created_by: string | null } | undefined
      if (!t) throw new ToolInputError(`#${id} не в работе — закрывать нечего`)
      await notifyCreator(t.created_by, finishText(t, outcome, note))
      return { ok: true, task: { id: t.id, status: t.status, outcome } }
    },
  },
]
