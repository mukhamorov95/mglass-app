import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { amoGetAll, getDomain, getPipelines } from '@/lib/amocrm'
import { findSalesPipeline } from '@/lib/salesZones'
import { buildMeasureMessage } from '@/lib/measure/message'
import { loadMeasurers } from '@/lib/measure/server'
import {
  ADDRESS_FIELD, OPEN_STATUSES, fieldByName, measureStageIds, phoneOf, planMeasureSync,
  type AmoFieldList, type AmoStatusEvent, type CreateAction, type ExistingRequest,
} from '@/lib/measure/amoSync'

// Исполнение плана lib/measure/amoSync.ts. К AmoCRM — только GET (события, сделки,
// контакты). Service-role — только из крона за CRON_SECRET.

const WEEK = 7 * 86400

type AmoLeadRaw = {
  id: number; name: string; responsible_user_id: number
  custom_fields_values?: AmoFieldList
  _embedded?: { contacts?: { id: number; is_main?: boolean }[] }
}
type AmoContactRaw = { id: number; name: string; custom_fields_values?: AmoFieldList }

export type SyncReport = {
  ok: true
  window: { from: string; to: string }
  events: number
  created: number
  createdDone: number
  closed: number
  cancelled: number
  skipped: number
  dry: boolean
  fresh: { id: number; client: string; address: string | null; manager: string | null }[]
}

async function statusEvents(from: number, to: number): Promise<AmoStatusEvent[]> {
  const out: AmoStatusEvent[] = []
  // Неделями и по очереди: события за 60 дней одним запросом amo отдаёт долго.
  for (let a = from; a < to; a += WEEK) {
    out.push(...await amoGetAll<AmoStatusEvent>('/events', {
      'filter[type][]': ['lead_status_changed'],
      'filter[created_at][from]': String(a),
      'filter[created_at][to]': String(Math.min(a + WEEK, to) - 1),
    }, 'events'))
  }
  return out
}

function chunks<T>(xs: T[], n: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n))
  return out
}

const iso = (sec: number) => new Date(sec * 1000).toISOString()
const fmt = (sec: number) => new Date(sec * 1000 + 3 * 3600_000).toISOString().slice(0, 16).replace('T', ' ')

export async function syncMeasuresFromAmo(svc: SupabaseClient, opts: { days: number; dry: boolean; now?: number }): Promise<SyncReport> {
  const now = Math.floor((opts.now ?? Date.now()) / 1000)
  const from = now - Math.round(opts.days * 86400)

  const sales = findSalesPipeline(await getPipelines())
  if (!sales) throw new Error('В amo не найдена воронка «Продажи»')
  const stages = measureStageIds(sales)
  if (!stages.assigned.size) throw new Error('В воронке «Продажи» нет этапа «Замер назначен»')

  const events = await statusEvents(from, now)

  // Открытые заявки старше окна: их сделку могли двинуть дальше давно — догружаем
  // события именно этих сделок с момента заявки (amo фильтрует по 10 сделок за запрос).
  const { data: openRows, error: openErr } = await svc.from('measure_requests')
    .select('amo_lead_id, created_at').not('amo_lead_id', 'is', null).in('status', [...OPEN_STATUSES])
  if (openErr) throw new Error(`Открытые заявки не прочитаны: ${openErr.message}`)
  const inWindow = new Set(events.map(e => e.entity_id))
  const stale = (openRows ?? []).filter(r => !inWindow.has(Number(r.amo_lead_id)))
  if (stale.length) {
    const since = Math.min(...stale.map(r => Math.floor(Date.parse(r.created_at as string) / 1000))) - 3600
    const seen = new Set(events.map(e => e.id))
    for (const part of chunks([...new Set(stale.map(r => Number(r.amo_lead_id)))], 10)) {
      const got = await amoGetAll<AmoStatusEvent>('/events', {
        'filter[entity]': 'lead',
        'filter[entity_id][]': part.map(String),
        'filter[type][]': ['lead_status_changed'],
        'filter[created_at][from]': String(since),
        'filter[created_at][to]': String(now),
      }, 'events')
      for (const e of got) if (!seen.has(e.id)) { seen.add(e.id); events.push(e) }
    }
  }
  const leadIds = [...new Set(events.map(e => e.entity_id))]

  const existing: ExistingRequest[] = []
  for (const part of chunks(leadIds, 300)) {
    const { data, error } = await svc.from('measure_requests')
      .select('id, amo_lead_id, amo_event_id, amo_done_event_id, status').in('amo_lead_id', part)
    if (error) throw new Error(`Заявки на замер не прочитаны: ${error.message}`)
    existing.push(...(data ?? []) as ExistingRequest[])
  }

  const actions = planMeasureSync(events, existing, stages)
  const creates = actions.filter((a): a is CreateAction => a.kind === 'create')
  const report: SyncReport = {
    ok: true, window: { from: iso(from), to: iso(now) }, events: events.length,
    created: 0, createdDone: 0, closed: 0, cancelled: 0, skipped: 0, dry: opts.dry, fresh: [],
  }

  // Один замерщик в штате — проведённый замер записываем на него; больше одного —
  // замерщика не угадываем, проведённая заявка остаётся без него (видна в пуле руководителю).
  const measurers = await loadMeasurers(svc)
  const sole = measurers.length === 1 ? measurers[0] : null

  // Сделки и контакты — только для создаваемых заявок.
  const leads = new Map<number, AmoLeadRaw>()
  const contacts = new Map<number, AmoContactRaw>()
  const managers = new Map<number, { id: string; name: string | null }>()
  if (creates.length) {
    const ids = [...new Set(creates.map(c => c.leadId))]
    for (const part of chunks(ids, 200)) {
      for (const l of await amoGetAll<AmoLeadRaw>('/leads', { with: 'contacts', 'filter[id][]': part.map(String) }, 'leads')) leads.set(l.id, l)
    }
    const cIds = [...new Set([...leads.values()].map(l => {
      const cs = l._embedded?.contacts ?? []
      return (cs.find(c => c.is_main) ?? cs[0])?.id
    }).filter((x): x is number => !!x))]
    for (const part of chunks(cIds, 200)) {
      for (const c of await amoGetAll<AmoContactRaw>('/contacts', { 'filter[id][]': part.map(String) }, 'contacts')) contacts.set(c.id, c)
    }
    const { data: users, error } = await svc.from('users').select('id, name, amo_user_id').not('amo_user_id', 'is', null)
    if (error) throw new Error(`Сотрудники не прочитаны: ${error.message}`)
    for (const u of users ?? []) managers.set(Number(u.amo_user_id), { id: u.id as string, name: (u.name as string | null) ?? null })
  }

  for (const a of actions) {
    if (a.kind === 'create') {
      const lead = leads.get(a.leadId)
      const cs = lead?._embedded?.contacts ?? []
      const contact = contacts.get((cs.find(c => c.is_main) ?? cs[0])?.id ?? -1)
      const manager = lead ? managers.get(lead.responsible_user_id) ?? null : null
      const fields = {
        deal_number: fieldByName(lead?.custom_fields_values, /^номер заказа$/i),
        client_name: contact?.name || lead?.name || `Сделка amo #${a.leadId}`,
        phone: phoneOf(contact?.custom_fields_values),
        amo_url: `https://${getDomain()}/leads/detail/${a.leadId}`,
        address: fieldByName(lead?.custom_fields_values, ADDRESS_FIELD) ?? fieldByName(contact?.custom_fields_values, ADDRESS_FIELD),
        scope: fieldByName(lead?.custom_fields_values, /^тип изделия$/i),
        notes: a.assignedAt
          ? `Из amo: этап «Замер назначен» ${fmt(a.assignedAt)}. Время замера — уточнить у менеджера или в задаче сделки.`
          : `Из amo: сделка переведена в «Замер проведён» ${fmt(a.doneAt!)} без заявки в приложении.`,
        visit_price: 0,
        payer: null,
        is_repeat: a.isRepeat,
      }
      const done = a.doneAt != null
      const row = {
        ...fields,
        amo_lead_id: a.leadId,
        amo_event_id: a.eventId,
        amo_done_event_id: a.doneEventId,
        repeat_of: a.repeatOf,
        structured_text: buildMeasureMessage({ ...fields, manager_name: manager?.name ?? null }),
        manager_id: manager?.id ?? null,
        manager_name: manager?.name ?? null,
        measurer_fee: 0,
        status: done ? 'done' : 'new',
        ...(done ? { measurer_id: sole?.id ?? null, measurer_name: sole?.name ?? null, scheduled_at: iso(a.doneAt!) } : {}),
        created_at: iso(a.assignedAt ?? a.doneAt!),
      }
      if (opts.dry) { report.created++; if (done) report.createdDone++; continue }
      const { data, error } = await svc.from('measure_requests').insert(row).select('id').single()
      // 23505 — то же событие уже записал параллельный прогон.
      if (error?.code === '23505') { report.skipped++; continue }
      if (error) throw new Error(`Заявка по сделке ${a.leadId} не создана: ${error.message}`)
      report.created++
      if (done) report.createdDone++
      else if (now - (a.assignedAt ?? 0) < 86400) report.fresh.push({ id: data.id as number, client: fields.client_name, address: fields.address, manager: manager?.name ?? null })
    } else if (a.kind === 'close') {
      if (opts.dry) { report.closed++; continue }
      const { data: cur, error: readErr } = await svc.from('measure_requests')
        .select('measurer_id, measurer_name, scheduled_at, status').eq('id', a.requestId).maybeSingle()
      if (readErr) throw new Error(`Заявка ${a.requestId} не прочитана: ${readErr.message}`)
      if (!cur || !OPEN_STATUSES.has(cur.status as string)) { report.skipped++; continue }
      const { error } = await svc.from('measure_requests').update({
        status: 'done',
        amo_done_event_id: a.doneEventId,
        measurer_id: cur.measurer_id ?? sole?.id ?? null,
        measurer_name: cur.measurer_id ? cur.measurer_name : sole?.name ?? null,
        scheduled_at: cur.scheduled_at ?? iso(a.doneAt),
        updated_at: new Date().toISOString(),
      }).eq('id', a.requestId).in('status', [...OPEN_STATUSES])
      if (error?.code === '23505') { report.skipped++; continue }
      if (error) throw new Error(`Заявка ${a.requestId} не закрыта: ${error.message}`)
      report.closed++
    } else {
      if (opts.dry) { report.cancelled++; continue }
      const { error } = await svc.from('measure_requests').update({
        status: 'cancelled',
        cancel_reason: 'Сделка закрыта в amo как нереализованная',
        cancelled_by_name: 'amo',
        cancelled_at: iso(a.at),
        updated_at: new Date().toISOString(),
      }).eq('id', a.requestId).in('status', [...OPEN_STATUSES])
      if (error) throw new Error(`Заявка ${a.requestId} не отменена: ${error.message}`)
      report.cancelled++
    }
  }
  return report
}
