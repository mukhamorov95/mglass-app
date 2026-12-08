import 'server-only'
import { amoGet, amoGetAll, getDomain, getPipelines } from '@/lib/amocrm'
import { getAmoUserNames } from '@/lib/amoPeople'
import { findSalesPipeline } from '@/lib/salesZones'
import { createServiceClient } from '@/lib/supabase-service'
import { appDealCard, appStageId, WON_STAGE, type AppDealRow } from '@/lib/crm/appDeals'
import {
  buildColumns, LOST, phoneDigits, retimeAmoCards, toCard, WON,
  type AmoBoardLead, type BoardCard, type BoardColumn, type BoardContact,
} from '@/lib/crm/pipelineBoard'

// Воронка «Продажи»: сделки amo (только GET) + сделки, заведённые в приложении.
// Открытые — все, закрытые — за CLOSED_DAYS. Service-role читает только deals и имена
// сотрудников; вызывает это лишь /api/crm/pipeline за requireOwner.

export const CLOSED_DAYS = 30

type ContactRaw = { id: number; name: string; custom_fields_values?: { field_code?: string; values?: { value?: unknown }[] }[] | null }

export type Board = {
  columns: BoardColumn[]
  people: string[]
  stages: string[]
  staff: { id: string; name: string }[]
  lossReasons: string[]
  fetchedAt: string
  closedDays: number
}

const APP_DEAL_COLS = 'id, title, client_name, phone, stage, price, product, tags, source, manager_id, created_by, created_at, updated_at, stage_changed_at, next_contact_at, lost_at, lost_reason, won_at, order_no'

function statusFilter(pipelineId: number, ids: number[]): Record<string, string> {
  const p: Record<string, string> = {}
  ids.forEach((id, i) => {
    p[`filter[statuses][${i}][pipeline_id]`] = String(pipelineId)
    p[`filter[statuses][${i}][status_id]`] = String(id)
  })
  return p
}

async function contactsById(ids: number[]): Promise<Map<number, BoardContact>> {
  const out = new Map<number, BoardContact>()
  const chunks: string[][] = []
  for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200).map(String))
  // Пачки параллельно: их 2–3, лимит amo (7 запросов в секунду) не задевается.
  const lists = await Promise.all(chunks.map(part => amoGetAll<ContactRaw>('/contacts', { 'filter[id][]': part }, 'contacts')))
  for (const c of lists.flat()) {
    const phones = (c.custom_fields_values ?? [])
      .filter(f => f.field_code === 'PHONE')
      .flatMap(f => (f.values ?? []).map(v => phoneDigits(v.value)))
      .filter((x): x is string => !!x)
    out.set(c.id, { id: c.id, name: c.name, phones: [...new Set(phones)] })
  }
  return out
}

/** Этапы, которые можно поставить сделке приложения: открытые этапы «Продаж» в порядке amo + «Успешно реализовано». */
export function appStages(statuses: { id: number; name: string; sort: number }[]): string[] {
  return [...statuses]
    .sort((a, b) => a.sort - b.sort)
    .filter(s => s.id !== WON && s.id !== LOST && !/неразобран/i.test(s.name))
    .map(s => s.name)
    .concat(WON_STAGE)
}

export async function salesStatuses() {
  const sales = findSalesPipeline(await getPipelines())
  if (!sales) throw new Error('В amo не найдена воронка «Продажи»')
  return sales
}

type NextStep = { due_at: string; title: string }

async function appDeals(now: number): Promise<{ rows: AppDealRow[]; staff: { id: string; name: string }[]; next: Map<number, NextStep> }> {
  const svc = createServiceClient()
  const since = new Date(now - CLOSED_DAYS * 86_400_000).toISOString()
  const [deals, users] = await Promise.all([
    svc.from('deals').select(APP_DEAL_COLS)
      .eq('system_of_record', 'app').is('archived_at', null)
      .or(`and(lost_at.is.null,won_at.is.null),lost_at.gte.${since},won_at.gte.${since}`)
      .order('created_at', { ascending: false }).limit(1000),
    svc.from('users').select('id, name, role').in('role', ['admin', 'ceo', 'manager', 'commercial']),
  ])
  if (deals.error) throw new Error(`сделки приложения: ${deals.error.message}`)
  const staff = ((users.data ?? []) as { id: string; name: string | null }[])
    .filter(u => u.name).map(u => ({ id: u.id, name: u.name! }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
  const rows = (deals.data ?? []) as AppDealRow[]
  // Следующий шаг — ближайшая невыполненная задача; читаем одним запросом на все сделки.
  const next = new Map<number, NextStep>()
  if (rows.length) {
    const { data: tasks, error } = await svc.from('deal_tasks').select('deal_id, due_at, title')
      .in('deal_id', rows.map(r => r.id)).is('done_at', null).order('due_at', { ascending: true }).limit(5000)
    if (error) throw new Error(`задачи сделок: ${error.message}`)
    for (const t of (tasks ?? []) as (NextStep & { deal_id: number })[]) if (!next.has(t.deal_id)) next.set(t.deal_id, t)
    // № заказа не вписан — берём номер первого договора, как в карточке сделки.
    const noNo = rows.filter(r => !r.order_no).map(r => r.id)
    if (noNo.length) {
      const { data: cons, error: cErr } = await svc.from('contracts').select('deal_id, number')
        .in('deal_id', noNo).not('number', 'is', null).order('created_at', { ascending: true }).limit(5000)
      if (cErr) throw new Error(`договоры сделок: ${cErr.message}`)
      const first = new Map<number, string>()
      for (const c of (cons ?? []) as { deal_id: number; number: string }[]) if (!first.has(c.deal_id)) first.set(c.deal_id, c.number)
      for (const r of rows) if (!r.order_no) r.order_no = first.get(r.id) ?? null
    }
  }
  return { rows, staff, next }
}

// Снимок amo — самое медленное (6–8 запросов, 8–20 с через вход из РФ); его кэширует маршрут.
export type AmoSnapshot = {
  statuses: { id: number; name: string; sort: number }[]
  cards: BoardCard[]
  lossReasons: string[]
  at: number
}

export async function fetchAmoSnapshot(now = Date.now()): Promise<AmoSnapshot> {
  const sales = await salesStatuses()
  const statuses = sales._embedded.statuses
  const openIds = statuses.filter(s => s.id !== WON && s.id !== LOST).map(s => s.id)
  const closedFrom = String(Math.floor((now - CLOSED_DAYS * 86_400_000) / 1000))

  const [open, closed, people, reasons] = await Promise.all([
    amoGetAll<AmoBoardLead>('/leads', { with: 'contacts', ...statusFilter(sales.id, openIds) }, 'leads'),
    amoGetAll<AmoBoardLead>('/leads', { with: 'contacts,loss_reason', ...statusFilter(sales.id, [WON, LOST]), 'filter[closed_at][from]': closedFrom }, 'leads'),
    getAmoUserNames(),
    amoGet<{ _embedded?: { loss_reasons?: { id: number; name: string }[] } }>('/leads/loss_reasons', {}, 3600),
  ])

  // amo без фильтра по закрытию отдал бы всё; страхуемся и на своей стороне.
  const recentClosed = closed.filter(l => (l.closed_at ?? 0) * 1000 >= now - CLOSED_DAYS * 86_400_000)
  const leads = [...open, ...recentClosed]
  const contactIds = [...new Set(leads.flatMap(l => (l._embedded?.contacts ?? []).map(c => c.id)))]
  const contacts = await contactsById(contactIds)
  const names = new Map(people.map(p => [p.id, p.name]))
  const lossReasons = new Map((reasons?._embedded?.loss_reasons ?? []).map(r => [r.id, r.name]))
  return {
    statuses,
    cards: leads.map(l => toCard(l, contacts, names, lossReasons, getDomain(), now)),
    lossReasons: [...lossReasons.values()],
    at: now,
  }
}

/** Доска = снимок amo (может быть из кэша) + сделки приложения (всегда свежие: их только что двигали). */
export async function buildSalesBoard(snap: AmoSnapshot, now = Date.now()): Promise<Board> {
  const app = await appDeals(now)
  // Снимок amo может быть давним: «просрочено/сегодня» считаем на сейчас по времени задачи.
  const cards: BoardCard[] = retimeAmoCards(snap.cards, now)
  // Сделка приложения с этапом, которого больше нет в amo, встаёт в первую колонку, а не пропадает.
  const staffNames = new Map(app.staff.map(s => [s.id, s.name]))
  const firstOpen = [...snap.statuses].sort((a, b) => a.sort - b.sort).find(s => s.id !== WON && s.id !== LOST && !/неразобран/i.test(s.name))
  for (const row of app.rows) {
    const stageId = appStageId(row, snap.statuses) ?? firstOpen?.id
    if (stageId != null) cards.push(appDealCard(row, stageId, staffNames, now, app.next.get(row.id) ?? null))
  }
  return {
    columns: buildColumns(snap.statuses, cards),
    people: [...new Set(cards.map(c => c.responsible).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, 'ru')),
    stages: appStages(snap.statuses),
    staff: app.staff,
    lossReasons: snap.lossReasons,
    fetchedAt: new Date(snap.at).toISOString(),
    closedDays: CLOSED_DAYS,
  }
}
