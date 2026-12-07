import { describe, expect, it } from 'vitest'
import {
  fromAvitoLeadEvent, fromPbxCall, fromSiteLead, fromWazzupIncoming, fromWazzupOutgoing, planBatch, wazzupChannel,
  type ProjectedItem,
} from '@/lib/crm/sources'
import { bodyToObject, parseEnvybox } from '@/lib/crm/envybox'

const inRow = (over: Partial<Parameters<typeof fromWazzupIncoming>[0]> = {}) => ({
  id: 'u1', wazzup_message_id: 'w1', chat_id: '79151291277', chat_type: 'whatsapp', message_type: 'text',
  text: 'Здравствуйте', contact_name: 'Анна', attachments_json: [],
  raw_payload_json: { dateTime: '2026-12-01T10:00:00Z', contact: { name: 'Анна', phone: '79151291277' } },
  received_at: '2026-12-01T10:00:02Z', created_at: '2026-12-01T10:00:02Z', ...over,
})

describe('каналы Wazzup', () => {
  it('WhatsApp — 10 цифр номера, Telegram и MAX — id чата, группы пропускаем', () => {
    expect(wazzupChannel('whatsapp', '79151291277')).toEqual({ kind: 'whatsapp', value: '9151291277' })
    expect(wazzupChannel('telegram', 'abc123')).toEqual({ kind: 'telegram', value: 'abc123' })
    expect(wazzupChannel('max', '42')).toEqual({ kind: 'max', value: '42' })
    expect(wazzupChannel('whatsgroup', '1203630@g.us')).toBeNull()
    expect(wazzupChannel('telegram', '')).toBeNull()
  })

  it('входящее: клиент, время из пакета, телефон вторым каналом', () => {
    const item = fromWazzupIncoming(inRow())!
    expect(item.channels).toEqual([{ kind: 'whatsapp', value: '9151291277' }, { kind: 'phone', value: '9151291277' }])
    expect(item.activity).toMatchObject({ direction: 'in', author_kind: 'client', source: 'wazzup', external_id: 'w1', occurred_at: '2026-12-01T10:00:00.000Z', attachments: null })
  })

  it('WhatsApp без телефона в пакете и исходящее WhatsApp всё равно несут телефон: звонок найдёт того же клиента', () => {
    const noPhone = fromWazzupIncoming(inRow({ raw_payload_json: { contact: { name: 'Анна' } } }))!
    expect(noPhone.channels).toEqual([{ kind: 'whatsapp', value: '9151291277' }, { kind: 'phone', value: '9151291277' }])
    const out = fromWazzupOutgoing({ wazzup_message_id: 'o2', chat_id: '79151291277', chat_type: 'whatsapp', author_name: 'Яна', sent_from_app: false, message_type: 'text', text: 'Да', content_uri: null, sent_at: '2026-12-01T10:05:00Z', received_at: '2026-12-01T10:05:01Z' })!
    expect(out.channels).toEqual([{ kind: 'whatsapp', value: '9151291277' }, { kind: 'phone', value: '9151291277' }])
  })

  it('входящее без id Wazzup не теряется: ключ — id строки', () => {
    expect(fromWazzupIncoming(inRow({ wazzup_message_id: null }))!.activity.external_id).toBe('raw:u1')
  })

  it('Telegram: username — подпись канала', () => {
    const item = fromWazzupIncoming(inRow({ chat_type: 'telegram', chat_id: 'tg9', raw_payload_json: { contact: { username: 'anna' } } }))!
    expect(item.channels).toEqual([{ kind: 'telegram', value: 'tg9', label: '@anna' }])
  })

  it('исходящее менеджера: автор и текст', () => {
    const item = fromWazzupOutgoing({ wazzup_message_id: 'o1', chat_id: 'tg9', chat_type: 'telegram', author_name: 'Яна', sent_from_app: true, message_type: 'text', text: 'Добрый день', content_uri: null, sent_at: '2026-12-01T10:05:00Z', received_at: '2026-12-01T10:05:01Z' })!
    expect(item.activity).toMatchObject({ direction: 'out', author_kind: 'manager', author_name: 'Яна', text: 'Добрый день', external_id: 'o1' })
  })
})

describe('звонки, Авито, сайты', () => {
  const call = { uuid: 'c1', started_at: '2026-12-01T09:00:00Z', direction: 'in', client_phone: '+7 915 129-12-77', ext: '101', talk_sec: 30, duration_sec: 40, answered: true, fetched_at: '2026-12-01T09:10:00Z' }
  it('звонок: телефон клиента, запись по uuid в АТС; внутренние звонки пропускаем', () => {
    expect(fromPbxCall(call)!.activity).toMatchObject({ kind: 'call', direction: 'in', external_id: 'c1', meta: { uuid: 'c1', answered: true, talk_sec: 30 } })
    expect(fromPbxCall({ ...call, direction: 'local' })).toBeNull()
    expect(fromPbxCall({ ...call, client_phone: '101' })).toBeNull()
  })

  it('Авито M GLASS: автор null — клиент, AI — бот, иначе менеджер', () => {
    const base = { id: 7, kind: 'message', text: 'Сколько стоит?', created_at: '2026-11-01T10:00:00Z', lead: { avito_chat_id: 'u2i-1', phone: null, name: 'Олег' } }
    expect(fromAvitoLeadEvent({ ...base, author: null })!.activity).toMatchObject({ direction: 'in', author_kind: 'client' })
    expect(fromAvitoLeadEvent({ ...base, author: 'AI' })!.activity).toMatchObject({ direction: 'out', author_kind: 'bot' })
    expect(fromAvitoLeadEvent({ ...base, author: 'Менеджер' })!.activity).toMatchObject({ author_kind: 'manager' })
    expect(fromAvitoLeadEvent({ ...base, kind: 'call', author: null })).toBeNull()
    expect(fromAvitoLeadEvent({ ...base, author: null, lead: null })).toBeNull()
  })

  it('форма сайта: без телефона не клиент', () => {
    const row = { id: 3, created_at: '2026-12-01T10:00:00Z', name: 'Ира', phone: '8 (915) 129-12-77', comment: 'Зеркало 80×120', context: 'zerkala', source: 'site' }
    expect(fromSiteLead(row)!.channels).toEqual([{ kind: 'phone', value: '9151291277' }])
    expect(fromSiteLead(row)!.activity.text).toBe('Зеркало 80×120\nzerkala')
    expect(fromSiteLead({ ...row, phone: 'нет' })).toBeNull()
  })
})

describe('planBatch — склейка клиентов', () => {
  const msg = (channels: ProjectedItem['channels'], id: string, name: string | null = null): ProjectedItem => ({
    channels, name,
    activity: { kind: 'message', channel: channels[0].kind, direction: 'in', author_kind: 'client', author_name: null, text: null, attachments: null, meta: null, source: 's', external_id: id, occurred_at: '2026-12-01T00:00:00Z' },
  })

  it('известный канал — к существующему клиенту, новых не заводим', () => {
    const plan = planBatch([msg([{ kind: 'telegram', value: 't1' }], 'a')], new Map([['telegram:t1', 5]]))
    expect(plan.newContacts).toEqual([])
    expect(plan.newChannels).toEqual([])
    expect(plan.activities[0].contact).toBe(5)
  })

  it('WhatsApp и звонок с одного номера в одной пачке — один новый клиент', () => {
    const plan = planBatch([
      msg([{ kind: 'whatsapp', value: '9151291277' }, { kind: 'phone', value: '9151291277' }], 'a'),
      msg([{ kind: 'phone', value: '9151291277' }], 'b', 'Анна'),
    ], new Map())
    expect(plan.newContacts).toEqual([{ tempId: 'new:0', name: 'Анна' }])
    expect(plan.newChannels.map(c => c.channel.kind)).toEqual(['whatsapp', 'phone'])
    expect(plan.activities.map(a => a.contact)).toEqual(['new:0', 'new:0'])
  })

  it('новый канал известного клиента дописывается ему', () => {
    const plan = planBatch([msg([{ kind: 'whatsapp', value: '9151291277' }, { kind: 'phone', value: '9151291277' }], 'a')], new Map([['phone:9151291277', 8]]))
    expect(plan.newContacts).toEqual([])
    expect(plan.newChannels).toEqual([{ contact: 8, channel: { kind: 'whatsapp', value: '9151291277' } }])
  })

  it('каналы указывают на двух клиентов — берём первого, чужой канал не перепривязываем', () => {
    const plan = planBatch([msg([{ kind: 'telegram', value: 't1' }, { kind: 'phone', value: '9151291277' }], 'a')], new Map([['telegram:t1', 1], ['phone:9151291277', 2]]))
    expect(plan.activities[0].contact).toBe(1)
    expect(plan.newChannels).toEqual([])
  })
})

describe('Envybox', () => {
  it('форма: телефон, имя, страница', () => {
    const body = bodyToObject('application/x-www-form-urlencoded', 'phone=%2B79151291277&name=%D0%98%D1%80%D0%B0&url=https%3A%2F%2Fmglass.pro%2F')
    expect(parseEnvybox(body)).toEqual({ name: 'Ира', phone: '+79151291277', comment: '', context: 'Envybox · https://mglass.pro/', source: 'envybox' })
  })
  it('JSON с вложенным объектом', () => {
    expect(parseEnvybox(bodyToObject('application/json', '{"lead":{"tel":"89151291277","comment":"перезвоните"}}'))).toMatchObject({ phone: '89151291277', comment: 'перезвоните' })
  })
  it('без телефона — не заявка', () => {
    expect(parseEnvybox({ name: 'x', phone: '123' })).toBeNull()
  })
})
