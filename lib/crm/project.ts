// Э1 розничной CRM: разбор источников в contacts / contact_channels / activities.
// Идемпотентно: событие уникально по (source, external_id), канал — по (kind, value),
// поэтому повторный проход по тем же строкам ничего не дублирует. Курсор по каждому
// источнику — в crm_projector_state; одновременно работает только один проход (замок
// там же), иначе два прохода завели бы одного клиента дважды.

import type { SupabaseClient } from '@supabase/supabase-js'
import {
  planBatch, fromAvitoLeadEvent, fromPbxCall, fromSiteLead, fromWazzupIncoming, fromWazzupOutgoing,
  type Channel, type LeadEventRow, type PbxCallRow, type ProjectedItem, type SiteLeadRow, type WazzupInRow, type WazzupOutRow,
} from './sources'

type Source = {
  name: string
  table: string
  tsColumn: string
  select: string
  map: (row: Record<string, unknown>) => ProjectedItem | null
  only?: { column: string; value: string }
}

export const SOURCES: Source[] = [
  {
    name: 'wazzup_in', table: 'avito_messages_raw', tsColumn: 'created_at',
    select: 'id, wazzup_message_id, chat_id, chat_type, message_type, text, contact_name, attachments_json, raw_payload_json, received_at, created_at',
    map: r => fromWazzupIncoming(r as unknown as WazzupInRow),
  },
  {
    name: 'wazzup_out', table: 'wazzup_outgoing_messages', tsColumn: 'received_at',
    select: 'wazzup_message_id, chat_id, chat_type, author_name, sent_from_app, message_type, text, content_uri, sent_at, received_at',
    map: r => fromWazzupOutgoing(r as unknown as WazzupOutRow),
  },
  {
    name: 'pbx', table: 'pbx_calls', tsColumn: 'fetched_at',
    select: 'uuid, started_at, direction, client_phone, ext, talk_sec, duration_sec, answered, fetched_at',
    map: r => fromPbxCall(r as unknown as PbxCallRow),
  },
  {
    name: 'avito_mglass', table: 'crm_lead_events', tsColumn: 'created_at',
    select: 'id, kind, text, author, created_at, lead:crm_leads(avito_chat_id, phone, name)',
    map: r => fromAvitoLeadEvent(r as unknown as LeadEventRow),
    only: { column: 'kind', value: 'message' },
  },
  {
    name: 'site', table: 'site_leads', tsColumn: 'created_at',
    select: 'id, created_at, name, phone, comment, context, source',
    map: r => fromSiteLead(r as unknown as SiteLeadRow),
  },
]

const LOCK_ID = '_lock'
const LOCK_SECONDS = 55

export async function acquireLock(sb: SupabaseClient): Promise<boolean> {
  const now = new Date()
  await sb.from('crm_projector_state').upsert({ source: LOCK_ID }, { onConflict: 'source', ignoreDuplicates: true })
  const { data, error } = await sb.from('crm_projector_state')
    .update({ locked_until: new Date(now.getTime() + LOCK_SECONDS * 1000).toISOString(), updated_at: now.toISOString() })
    .eq('source', LOCK_ID).lt('locked_until', now.toISOString()).select('source')
  if (error) throw new Error(`lock: ${error.message}`)
  return (data ?? []).length === 1
}

export async function releaseLock(sb: SupabaseClient) {
  await sb.from('crm_projector_state').update({ locked_until: 'epoch' }).eq('source', LOCK_ID)
}

async function existingChannels(sb: SupabaseClient, channels: Channel[]): Promise<Map<string, number>> {
  const found = new Map<string, number>()
  const values = [...new Set(channels.map(c => c.value))]
  for (let i = 0; i < values.length; i += 200) {
    const { data, error } = await sb.from('contact_channels').select('kind, value, contact_id').in('value', values.slice(i, i + 200))
    if (error) throw new Error(`contact_channels: ${error.message}`)
    for (const r of (data ?? []) as { kind: string; value: string; contact_id: number }[]) {
      found.set(`${r.kind}:${r.value}`, r.contact_id)
    }
  }
  return found
}

// Пишет пачку событий. Возвращает число новых событий в ленте.
export async function writeBatch(sb: SupabaseClient, items: ProjectedItem[]): Promise<number> {
  if (!items.length) return 0
  const plan = planBatch(items, await existingChannels(sb, items.flatMap(i => i.channels)))

  const ids = new Map<string, number>()
  if (plan.newContacts.length) {
    const { data, error } = await sb.from('contacts')
      .insert(plan.newContacts.map(c => ({ name: c.name, segment: 'b2c' })))
      .select('id')
    if (error || !data || data.length !== plan.newContacts.length) throw new Error(`contacts: ${error?.message ?? 'count mismatch'}`)
    // PostgREST возвращает вставленные строки в порядке массива.
    plan.newContacts.forEach((c, i) => ids.set(c.tempId, (data[i] as { id: number }).id))
  }
  const resolve = (c: number | string) => (typeof c === 'number' ? c : ids.get(c)!)

  if (plan.newChannels.length) {
    const { error } = await sb.from('contact_channels').upsert(
      plan.newChannels.map(n => ({ contact_id: resolve(n.contact), kind: n.channel.kind, value: n.channel.value, label: n.channel.label ?? null })),
      { onConflict: 'kind,value', ignoreDuplicates: true },
    )
    if (error) throw new Error(`contact_channels insert: ${error.message}`)
  }

  // Одно событие могло прийти дважды в пачке (два источника на одно сообщение не бывает,
  // но перекрытие курсора бывает) — upsert с ignoreDuplicates не терпит дублей в массиве.
  const seen = new Set<string>()
  const rows = plan.activities
    .filter(a => { const k = `${a.activity.source}:${a.activity.external_id}`; if (seen.has(k)) return false; seen.add(k); return true })
    .map(a => ({ ...a.activity, contact_id: resolve(a.contact) }))
  const { data, error } = await sb.from('activities')
    .upsert(rows, { onConflict: 'source,external_id', ignoreDuplicates: true })
    .select('id')
  if (error) throw new Error(`activities: ${error.message}`)

  // Источник клиента — сайт из первого сообщения с готовым текстом кнопки. Ставим только
  // пустой: первый сайт не перезаписываем, ручной источник тоже.
  const sites = new Map<number, string>()
  for (const a of plan.activities) {
    const site = a.activity.direction === 'in' ? a.activity.meta?.site : null
    const id = resolve(a.contact)
    if (typeof site === 'string' && !sites.has(id)) sites.set(id, site)
  }
  for (const [id, site] of sites) {
    const { error: sErr } = await sb.from('contacts')
      .update({ source_site: site, source_at: new Date().toISOString() })
      .eq('id', id).is('source_site', null)
    if (sErr) throw new Error(`contacts.source_site: ${sErr.message}`)
  }
  return (data ?? []).length
}

export type SourceReport = { source: string; read: number; written: number; skipped: number; cursor: string | null }

// Один проход по источнику: строки новее курсора, по возрастанию времени. Строки с тем же
// временем, что курсор, читаем ещё раз (>=): события уникальны, лишнее отсеется, а
// пропустить строку, записанную в ту же миллисекунду, нельзя.
export async function projectSource(sb: SupabaseClient, src: Source, limit = 500): Promise<SourceReport> {
  const { data: state } = await sb.from('crm_projector_state').select('cursor_at').eq('source', src.name).maybeSingle()
  const cursor = (state as { cursor_at: string | null } | null)?.cursor_at ?? null

  let q = sb.from(src.table).select(src.select)
  if (src.only) q = q.eq(src.only.column, src.only.value)
  if (cursor) q = q.gte(src.tsColumn, cursor)
  const { data, error } = await q.order(src.tsColumn, { ascending: true }).limit(limit)
  if (error) throw new Error(`${src.table}: ${error.message}`)
  let rows = (data ?? []) as unknown as Record<string, unknown>[]
  if (!rows.length) return { source: src.name, read: 0, written: 0, skipped: 0, cursor }

  let next = String(rows[rows.length - 1][src.tsColumn])
  // Полная пачка из одной миллисекунды (импорт АТС 13.10 записал 639 звонков с одним
  // fetched_at): дочитываем эту миллисекунду целиком и только потом шагаем курсором
  // дальше. Раньше курсор перепрыгивал её после первых 500 строк, и 139 звонков не
  // попали в ленту.
  if (rows.length === limit && Date.parse(String(rows[0][src.tsColumn])) === Date.parse(next)) {
    let all = sb.from(src.table).select(src.select).eq(src.tsColumn, next)
    if (src.only) all = all.eq(src.only.column, src.only.value)
    const { data: cluster, error: cErr } = await all
    if (cErr) throw new Error(`${src.table}: ${cErr.message}`)
    rows = (cluster ?? []) as unknown as Record<string, unknown>[]
    next = new Date(Date.parse(next) + 1).toISOString()
  }

  const items = rows.map(src.map).filter((i): i is ProjectedItem => i !== null)
  const written = await writeBatch(sb, items)
  const { error: saveErr } = await sb.from('crm_projector_state')
    .upsert({ source: src.name, cursor_at: next, updated_at: new Date().toISOString() }, { onConflict: 'source' })
  if (saveErr) throw new Error(`cursor ${src.name}: ${saveErr.message}`)
  return { source: src.name, read: rows.length, written, skipped: rows.length - items.length, cursor: next }
}
