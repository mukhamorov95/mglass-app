import { fillTaskNames } from '@/lib/crm/taskNames'
import { NextResponse } from 'next/server'
import { requireCrmActor, type CrmActor } from '@/lib/crm/crmActor'
import { amoGetAll, getDomain } from '@/lib/amocrm'
import { getAmoUserNames } from '@/lib/amoPeople'
import { createServiceClient } from '@/lib/supabase-service'
import { isOwnerRole } from '@/lib/getRole'
import { inAppLeadUrl } from '@/lib/crm/pipelineBoard'
import { readSnapshot, snapshotAt, writeSnapshot } from '@/lib/crm/snapshots'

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
// Задачи amo — тоже точка отсчёта (08.12): снимок в crm_snapshots, из amo — только кнопкой владельца
// или если снимка ещё нет. Задачи приложения читаются на каждый запрос.
const KEY = 'amo_tasks'
let amoSnap: { at: number; rows: AgendaTask[] } | null = null

async function amoRows(pull: boolean): Promise<{ at: number; rows: AgendaTask[] }> {
  if (!pull && amoSnap && (await snapshotAt(KEY)) === amoSnap.at) return amoSnap
  if (!pull) {
    const saved = await readSnapshot<AgendaTask[]>(KEY)
    if (saved) return (amoSnap = { at: saved.at, rows: saved.data.map(r => ({ ...r, url: inAppLeadUrl(r.url) })) })
  }
  const rows = await amoTasks()
  const at = Date.now()
  await writeSnapshot(KEY, rows, at)
  return (amoSnap = { at, rows })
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
      url: t.entity_id && t.entity_type === 'leads' ? `/crm/lead/${t.entity_id}` : t.entity_id && t.entity_type ? `https://${domain}/${t.entity_type}/detail/${t.entity_id}` : null,
    }
  })
}

async function appTasks(actor: CrmActor): Promise<AgendaTask[]> {
  const db = createServiceClient()
  const query = db.from('deal_tasks')
    .select('id, deal_id, title, kind, due_at, assignee, assignee_name, deals!inner(title, client_name)')
    .is('done_at', null)
    .eq('deals.system_of_record', 'app')
    .is('deals.archived_at', null).is('deals.won_at', null).is('deals.lost_at', null)
  if (!actor.seeAll) {
    query.eq('assignee', actor.userId)
      .or(`manager_id.eq.${actor.userId},created_by.eq.${actor.userId}`, { referencedTable: 'deals' })
  }
  const { data, error } = await query.order('due_at').limit(1000)
  if (error) throw new Error(error.message)
  return (await fillTaskNames(db, (data ?? []) as unknown as { id: number; deal_id: number; title: string; kind: string; due_at: string; assignee: string | null; assignee_name: string | null; deals: { title: string | null; client_name: string | null } | null }[]))
    .map(t => ({
      key: `app-${t.id}`, origin: 'app' as const, text: t.title, kind: t.kind, dueAt: t.due_at,
      who: t.assignee_name, whoAmoId: null, whoUuid: t.assignee,
      dealName: t.deals?.title || t.deals?.client_name || null, url: `/crm/deal/${t.deal_id}`,
    }))
}

export async function GET(req: Request) {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor
  const fresh = new URL(req.url).searchParams.get('fresh') === '1' && isOwnerRole(actor.role)
  try {
    const [amo, app] = await Promise.all([amoRows(fresh), appTasks(actor)])
    const all = [...amo.rows, ...app].sort((x, y) => Date.parse(x.dueAt) - Date.parse(y.dueAt))
    const mine = (t: AgendaTask) => t.origin === 'amo' ? actor.amoUserId != null && t.whoAmoId === actor.amoUserId : t.whoUuid === actor.userId
    const rows = actor.seeAll ? all : all.filter(mine)
    return NextResponse.json({
      rows: rows.map(r => ({ ...r, mine: mine(r) })),
      seeAll: actor.seeAll,
      fetchedAt: new Date(amo.at).toISOString(),
      amoAt: new Date(amo.at).toISOString(),
      canPullAmo: isOwnerRole(actor.role),
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    console.error('crm agenda', e instanceof Error ? e.name : 'unknown')
    return NextResponse.json({ error: 'Не удалось загрузить задачи. Повторите попытку.' }, { status: 502 })
  }
}
