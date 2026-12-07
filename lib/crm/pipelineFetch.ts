import 'server-only'
import { amoGet, amoGetAll, getDomain, getPipelines } from '@/lib/amocrm'
import { getAmoUserNames } from '@/lib/amoPeople'
import { findSalesPipeline } from '@/lib/salesZones'
import {
  buildColumns, LOST, phoneDigits, toCard, WON,
  type AmoBoardLead, type BoardColumn, type BoardContact,
} from '@/lib/crm/pipelineBoard'

// Р1: воронка «Продажи» из amo. Только GET. Открытые сделки — все, закрытые — за CLOSED_DAYS.

export const CLOSED_DAYS = 30

type ContactRaw = { id: number; name: string; custom_fields_values?: { field_code?: string; values?: { value?: unknown }[] }[] | null }

export type Board = {
  columns: BoardColumn[]
  people: { id: number; name: string }[]
  fetchedAt: string
  closedDays: number
}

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

export async function fetchSalesBoard(now = Date.now()): Promise<Board> {
  const pipelines = await getPipelines()
  const sales = findSalesPipeline(pipelines)
  if (!sales) throw new Error('В amo не найдена воронка «Продажи»')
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
  const cards = leads.map(l => toCard(l, contacts, names, lossReasons, getDomain(), now))

  const responsibleIds = new Set(cards.map(c => c.responsibleId))
  return {
    columns: buildColumns(statuses, cards),
    people: people.filter(p => responsibleIds.has(p.id)).sort((a, b) => a.name.localeCompare(b.name, 'ru')),
    fetchedAt: new Date(now).toISOString(),
    closedDays: CLOSED_DAYS,
  }
}
