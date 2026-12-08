import { NextResponse } from 'next/server'
import { requireCrmActor } from '@/lib/crm/crmActor'
import { amoGetAll, getDomain } from '@/lib/amocrm'
import { getAmoUserNames } from '@/lib/amoPeople'
import { createServiceClient } from '@/lib/supabase-service'
import { loadAmoSnapshot, saveAmoSnapshot } from '@/lib/crm/amoSnapshotStore'

// «Задачи» CRM: открытые задачи amo (только GET — закрываются в amo) и задачи сделок приложения.
// Менеджер видит свои: amo — по responsible_user_id = его id в amo, приложения — по исполнителю.
export const runtime = 'nodejs'
export const maxDuration = 60

type AmoTask = { id: number; text: string | null; task_type_id: number; responsible_user_id: number; entity_id: number | null; entity_type: string | null; complete_till: number }
type AmoLead = { id: number; name: string; price: number | null }

export type AgendaTask = {
  key: string
  origin: 'amo' | 'app'
  text: string
  kind: string
  dueAt: string
  who: string | null
  whoAmoId: number | null
  whoUuid: string | null
  dealName: string | null
  url: string | null
}

const AMO_KIND: Record<number, string> = { 1: 'call', 2: 'meeting', 3: 'message' }
// Задачи amo — из сохранённого снимка (crm_amo_snapshots, kind 'agenda'): вход в amo не ходит.
// Новый снимок — по «Обновить из amo» владельца/РОП (?fresh=1) или один раз, если снимка нет.
// Задачи приложения читаются на каждый запрос.
const MEMO_MS = 60_000
let memo: { rows: AgendaTask[]; takenAt: number; readAt: number } | null = null
let pulling: Promise<{ rows: AgendaTask[]; takenAt: number }> | null = null

function pullAmoTasks(by: string): Promise<{ rows: AgendaTask[]; takenAt: number }> {
  pulling ??= amoTasks()
    .then(async rows => {
      const takenAt = Date.now()
      await saveAmoSnapshot('agenda', rows, takenAt, by)
      memo = { rows, takenAt, readAt: Date.now() }
      return { rows, takenAt }
    })
    .finally(() => { pulling = null })
  return pulling
}

async function storedAmoTasks(by: string): Promise<{ rows: AgendaTask[]; takenAt: number }> {
  if (memo && Date.now() - memo.readAt < MEMO_MS) return memo
  const row = await loadAmoSnapshot<AgendaTask[]>('agenda')
  if (!row) return pullAmoTasks(by)   // первый запуск: снимка ещё нет
  memo = { rows: row.data, takenAt: row.takenAt, readAt: Date.now() }
  return memo
}

async function amoTasks(): Promise<AgendaTask[]> {
  const [tasks, people] = await Promise.all([
    amoGetAll<AmoTask>('/tasks', { 'filter[is_completed]': '0' }, 'tasks'),
    getAmoUserNames(),
  ])
  const names = new Map(people.map(p => [p.id, p.name]))
  const leadIds = [...new Set(tasks.filter(t => t.entity_type === 'leads' && t.entity_id).map(t => t.entity_id as number))]
  const leads = new Map<number, AmoLead>()
  for (let i = 0; i < leadIds.length; i += 100) {
    const part = await amoGetAll<AmoLead>('/leads', { 'filter[id][]': leadIds.slice(i, i + 100).map(String) }, 'leads')
    for (const l of part) leads.set(l.id, l)
  }
  const domain = getDomain()
  return tasks.map(t => {
    const lead = t.entity_type === 'leads' && t.entity_id ? leads.get(t.entity_id) : undefined
    return {
      key: `amo-${t.id}`,
      origin: 'amo' as const,
      text: (t.text ?? '').trim() || 'Связаться',
      kind: AMO_KIND[t.task_type_id] ?? 'other',
      dueAt: new Date(t.complete_till * 1000).toISOString(),
      who: names.get(t.responsible_user_id) ?? null,
      whoAmoId: t.responsible_user_id,
      whoUuid: null,
      dealName: lead?.name ?? null,
      url: t.entity_id && t.entity_type ? `https://${domain}/${t.entity_type}/detail/${t.entity_id}` : null,
    }
  })
}

async function appTasks(): Promise<AgendaTask[]> {
  const { data, error } = await createServiceClient().from('deal_tasks')
    .select('id, deal_id, title, kind, due_at, assignee, assignee_name, deals(title, client_name)')
    .is('done_at', null).order('due_at').limit(1000)
  if (error) throw new Error(error.message)
  return ((data ?? []) as unknown as { id: number; deal_id: number; title: string; kind: string; due_at: string; assignee: string | null; assignee_name: string | null; deals: { title: string | null; client_name: string | null } | null }[])
    .map(t => ({
      key: `app-${t.id}`, origin: 'app' as const, text: t.title, kind: t.kind, dueAt: t.due_at,
      who: t.assignee_name, whoAmoId: null, whoUuid: t.assignee,
      dealName: t.deals?.title || t.deals?.client_name || null, url: `/deal/${t.deal_id}`,
    }))
}

export async function GET(req: Request) {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor
  // Тянуть из amo заново может только тот, кто видит всех; остальным «Обновить» — перечитать.
  const fresh = new URL(req.url).searchParams.get('fresh') === '1' && actor.seeAll
  try {
    const [amo, app] = await Promise.all([
      fresh ? pullAmoTasks(actor.userId) : storedAmoTasks(actor.userId),
      appTasks(),
    ])
    const all = [...amo.rows, ...app].sort((x, y) => Date.parse(x.dueAt) - Date.parse(y.dueAt))
    const mine = (t: AgendaTask) => t.origin === 'amo' ? actor.amoUserId != null && t.whoAmoId === actor.amoUserId : t.whoUuid === actor.userId
    const rows = actor.seeAll ? all : all.filter(mine)
    return NextResponse.json({
      rows: rows.map(r => ({ ...r, mine: mine(r) })),
      seeAll: actor.seeAll,
      fetchedAt: new Date(amo.takenAt).toISOString(),
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: `Задачи не собрались: ${(e as Error).message.slice(0, 200)}` }, { status: 502 })
  }
}
