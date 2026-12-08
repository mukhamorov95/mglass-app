// Э1 розничной CRM: как строка каждого источника превращается в событие ленты клиента.
// Чистые функции без базы — под тестами (__tests__/crm/sources.test.ts). Пишет их в базу
// lib/crm/project.ts, запускает крон /api/cron/crm-project.
//
// Источники и что из них берём:
//   avito_messages_raw        — входящие Wazzup (WhatsApp, Telegram, MAX); имя таблицы историческое
//   wazzup_outgoing_messages  — ответы менеджеров через Wazzup, с текстом и автором
//   pbx_calls                 — все звонки АТС (входящие, исходящие, пропущенные)
//   crm_lead_events           — переписка чатов Авито M GLASS (бот и менеджер)
//   site_leads                — формы сайтов, конструктор, Envybox

import { phoneKey } from '@/lib/b2c/phoneKey'
import { siteFromText } from './siteSource'

export type ChannelKind = 'phone' | 'whatsapp' | 'telegram' | 'max' | 'avito' | 'email'
export type Channel = { kind: ChannelKind; value: string; label?: string | null }

export type ActivityDraft = {
  kind: 'message' | 'call'
  channel: string
  direction: 'in' | 'out' | null
  author_kind: 'client' | 'manager' | 'bot' | 'auto' | 'system' | null
  author_name: string | null
  text: string | null
  attachments: unknown
  meta: Record<string, unknown> | null
  source: string
  external_id: string
  occurred_at: string
}

// Одно событие и каналы, по которым ищем (или заводим) клиента. Первый канал — основной.
export type ProjectedItem = { channels: Channel[]; name: string | null; activity: ActivityDraft }

const str = (v: unknown): string | null => (v === undefined || v === null || v === '' ? null : String(v))

function iso(...candidates: unknown[]): string {
  for (const c of candidates) {
    const s = str(c)
    if (s && !Number.isNaN(Date.parse(s))) return new Date(s).toISOString()
  }
  return new Date().toISOString()
}

// Канал по чату Wazzup. Группы (whatsgroup, telegroup, maxgroup) — не клиенты: пропускаем.
export function wazzupChannel(chatType: unknown, chatId: unknown): Channel | null {
  const id = str(chatId)
  if (!id) return null
  switch (str(chatType)) {
    case 'whatsapp': {
      const k = phoneKey(id)
      return k ? { kind: 'whatsapp', value: k } : null
    }
    case 'telegram': return { kind: 'telegram', value: id }
    case 'max':      return { kind: 'max', value: id }
    default:         return null
  }
}

function withPhone(primary: Channel, phone: unknown): Channel[] {
  // Чат WhatsApp и есть номер телефона: без этого звонок с того же номера (в пакете
  // Wazzup телефона нет у 649 из 5161 входящих, у исходящих — никогда) заводил бы
  // второго клиента.
  const k = phoneKey(phone) ?? (primary.kind === 'whatsapp' ? primary.value : null)
  return k ? [primary, { kind: 'phone', value: k }] : [primary]
}

export type WazzupInRow = {
  id: string
  wazzup_message_id: string | null
  chat_id: string | null
  chat_type: string | null
  message_type: string | null
  text: string | null
  contact_name: string | null
  attachments_json: unknown
  raw_payload_json: Record<string, unknown> | null
  received_at: string | null
  created_at: string
}

export function fromWazzupIncoming(r: WazzupInRow): ProjectedItem | null {
  const ch = wazzupChannel(r.chat_type, r.chat_id)
  if (!ch) return null
  const contact = (r.raw_payload_json?.contact ?? {}) as Record<string, unknown>
  const username = str(contact.username)
  if (username) ch.label = `@${username}`
  return {
    channels: withPhone(ch, contact.phone),
    name: str(r.contact_name) ?? str(contact.name),
    activity: {
      kind: 'message',
      channel: ch.kind,
      direction: 'in',
      author_kind: 'client',
      author_name: str(r.contact_name),
      text: str(r.text),
      attachments: Array.isArray(r.attachments_json) && r.attachments_json.length ? r.attachments_json : null,
      // site — домен из готового текста кнопки на сайте («Пишу с сайта mglass.pro»),
      // по нему writeBatch ставит клиенту источник (contacts.source_site).
      meta: { message_type: r.message_type, ...(siteFromText(r.text) ? { site: siteFromText(r.text) } : {}) },
      source: 'wazzup',
      external_id: str(r.wazzup_message_id) ?? `raw:${r.id}`,
      occurred_at: iso(r.raw_payload_json?.dateTime, r.received_at, r.created_at),
    },
  }
}

export type WazzupOutRow = {
  wazzup_message_id: string
  chat_id: string | null
  chat_type: string | null
  author_name: string | null
  sent_from_app: boolean | null
  message_type: string | null
  text: string | null
  content_uri: string | null
  sent_at: string | null
  received_at: string
}

export function fromWazzupOutgoing(r: WazzupOutRow): ProjectedItem | null {
  const ch = wazzupChannel(r.chat_type, r.chat_id)
  if (!ch) return null
  return {
    channels: withPhone(ch, null),
    name: null,
    activity: {
      kind: 'message',
      channel: ch.kind,
      direction: 'out',
      author_kind: 'manager',
      author_name: str(r.author_name),
      text: str(r.text),
      attachments: r.content_uri ? [{ uri: r.content_uri, type: r.message_type }] : null,
      meta: { message_type: r.message_type, sent_from_app: r.sent_from_app },
      source: 'wazzup',
      external_id: r.wazzup_message_id,
      occurred_at: iso(r.sent_at, r.received_at),
    },
  }
}

export type PbxCallRow = {
  uuid: string
  started_at: string
  direction: string
  client_phone: string | null
  ext: string | null
  talk_sec: number | null
  duration_sec: number | null
  answered: boolean | null
  fetched_at: string
}

export function fromPbxCall(r: PbxCallRow): ProjectedItem | null {
  if (r.direction !== 'in' && r.direction !== 'out') return null
  const k = phoneKey(r.client_phone)
  if (!k) return null
  return {
    channels: [{ kind: 'phone', value: k }],
    name: null,
    activity: {
      kind: 'call',
      channel: 'phone',
      direction: r.direction,
      author_kind: r.direction === 'in' ? 'client' : 'manager',
      author_name: null,
      text: null,
      attachments: null,
      // Запись разговора остаётся в АТС: по uuid её отдаёт API OnlinePBX.
      meta: { uuid: r.uuid, ext: r.ext, talk_sec: r.talk_sec ?? 0, duration_sec: r.duration_sec, answered: !!r.answered },
      source: 'pbx',
      external_id: r.uuid,
      occurred_at: iso(r.started_at),
    },
  }
}

export type LeadEventRow = {
  id: number
  kind: string
  text: string | null
  author: string | null
  created_at: string
  lead: { avito_chat_id: string | null; phone: string | null; name: string | null } | null
}

// Чаты Авито M GLASS живут в crm_lead_events: автор null — клиент, «AI» — бот Иван,
// остальное — менеджер (так их пишет /api/avito/webhook).
export function fromAvitoLeadEvent(r: LeadEventRow): ProjectedItem | null {
  if (r.kind !== 'message') return null
  const chat = str(r.lead?.avito_chat_id)
  if (!chat) return null
  const author = str(r.author)
  const byClient = author === null
  return {
    channels: withPhone({ kind: 'avito', value: chat }, r.lead?.phone),
    name: str(r.lead?.name),
    activity: {
      kind: 'message',
      channel: 'avito',
      direction: byClient ? 'in' : 'out',
      author_kind: byClient ? 'client' : author === 'AI' ? 'bot' : 'manager',
      author_name: author,
      text: str(r.text),
      attachments: null,
      meta: null,
      source: 'crm_lead_events',
      external_id: String(r.id),
      occurred_at: iso(r.created_at),
    },
  }
}

export type SiteLeadRow = {
  id: number
  created_at: string
  name: string | null
  phone: string | null
  comment: string | null
  context: string | null
  source: string | null
}

export function fromSiteLead(r: SiteLeadRow): ProjectedItem | null {
  const k = phoneKey(r.phone)
  if (!k) return null
  const text = [str(r.comment), str(r.context)].filter(Boolean).join('\n') || null
  return {
    channels: [{ kind: 'phone', value: k }],
    name: str(r.name),
    activity: {
      kind: 'message',
      channel: 'site',
      direction: 'in',
      author_kind: 'client',
      author_name: str(r.name),
      text,
      attachments: null,
      meta: { form: str(r.source) },
      source: 'site_leads',
      external_id: String(r.id),
      occurred_at: iso(r.created_at),
    },
  }
}

export const channelKey = (c: Channel) => `${c.kind}:${c.value}`

// План записи пачки: какому клиенту отдать каждое событие, каких клиентов завести,
// какие каналы добавить. existing — найденные в базе каналы (ключ → id клиента).
// Склейка только по точному совпадению канала; если каналы события указывают на двух
// разных клиентов, берём первого и чужой канал не перепривязываем.
export type BatchPlan = {
  newContacts: { tempId: string; name: string | null }[]
  newChannels: { contact: number | string; channel: Channel }[]
  activities: { contact: number | string; activity: ActivityDraft }[]
}

export function planBatch(items: ProjectedItem[], existing: Map<string, number>): BatchPlan {
  const owner = new Map<string, number | string>(existing)
  const plan: BatchPlan = { newContacts: [], newChannels: [], activities: [] }
  const named = new Map<string, number>()

  for (const item of items) {
    let contact: number | string | undefined
    for (const ch of item.channels) {
      const found = owner.get(channelKey(ch))
      if (found !== undefined) { contact = found; break }
    }
    if (contact === undefined) {
      contact = `new:${plan.newContacts.length}`
      plan.newContacts.push({ tempId: contact, name: item.name })
      named.set(contact, plan.newContacts.length - 1)
    } else if (typeof contact === 'string' && item.name) {
      const idx = named.get(contact)
      if (idx !== undefined && !plan.newContacts[idx].name) plan.newContacts[idx].name = item.name
    }
    for (const ch of item.channels) {
      const key = channelKey(ch)
      if (!owner.has(key)) {
        owner.set(key, contact)
        plan.newChannels.push({ contact, channel: ch })
      }
    }
    plan.activities.push({ contact, activity: item.activity })
  }
  return plan
}
