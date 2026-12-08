import { describe, expect, it } from 'vitest'
import { chatOptions, cleanNote, defaultChat, mailtoHref } from '@/lib/crm/composer'
import { pickTarget } from '@/lib/crm/reply'

describe('chatOptions', () => {
  it('каналы клиента в постоянном порядке, телефон не канал чата', () => {
    const o = chatOptions([{ kind: 'phone', value: '9001112233' }, { kind: 'max', value: 'm1' }, { kind: 'whatsapp', value: '9001112233' }, { kind: 'email', value: 'a@b.ru' }, { kind: 'telegram', value: 't1' }])
    expect(o.map(x => x.kind)).toEqual(['whatsapp', 'telegram', 'max', 'email'])
    expect(o.find(x => x.kind === 'email')?.viaWazzup).toBe(false)
  })
  it('дубли вида — один чип', () => {
    expect(chatOptions([{ kind: 'telegram', value: '1' }, { kind: 'telegram', value: '2' }])).toHaveLength(1)
  })
})

describe('defaultChat', () => {
  const o = chatOptions([{ kind: 'whatsapp', value: '9001112233' }, { kind: 'telegram', value: 't1' }])
  it('откуда писал последним', () => expect(defaultChat(o, 'telegram')).toBe('telegram'))
  it('иначе первый', () => expect(defaultChat(o, 'phone')).toBe('whatsapp'))
  it('нет каналов — null', () => expect(defaultChat([], 'telegram')).toBeNull())
})

describe('cleanNote / mailtoHref', () => {
  it('пустое и длинное отбрасывает', () => {
    expect(cleanNote('  ')).toBeNull()
    expect(cleanNote('x'.repeat(4001))).toBeNull()
    expect(cleanNote(' клиент просит звонить после 18 ')).toBe('клиент просит звонить после 18')
  })
  it('письмо кодирует текст', () => {
    expect(mailtoHref('a@b.ru', 'Добрый день & спасибо')).toBe('mailto:a%40b.ru?subject=M-Glass&body=%D0%94%D0%BE%D0%B1%D1%80%D1%8B%D0%B9%20%D0%B4%D0%B5%D0%BD%D1%8C%20%26%20%D1%81%D0%BF%D0%B0%D1%81%D0%B8%D0%B1%D0%BE')
  })
})

describe('pickTarget с выбранным каналом', () => {
  const rows = [
    { channel_id: 'c', chat_id: '79001112233', chat_type: 'whatsapp', created_at: '2026-12-08T10:00:00Z' },
    { channel_id: 'c', chat_id: 't1', chat_type: 'telegram', created_at: '2026-12-07T10:00:00Z' },
  ]
  it('без выбора — последний', () => expect(pickTarget(rows)?.chatType).toBe('whatsapp'))
  it('выбран Telegram — Telegram', () => expect(pickTarget(rows, 'telegram')?.chatId).toBe('t1'))
  it('выбран MAX, где клиент не писал — null', () => expect(pickTarget(rows, 'max')).toBeNull())
})
