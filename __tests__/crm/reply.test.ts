import { describe, expect, it } from 'vitest'
import { chatIdCandidates, cleanReply, pickTarget, replyEnabled, MAX_REPLY } from '@/lib/crm/reply'

describe('ответ из «Входящих»', () => {
  it('отправка выключена, пока флаг не равен 1', () => {
    expect(replyEnabled({})).toBe(false)
    expect(replyEnabled({ CRM_REPLY_ENABLED: 'true' })).toBe(false)
    expect(replyEnabled({ CRM_REPLY_ENABLED: '1' })).toBe(true)
  })

  it('WhatsApp ищется номером с кодом страны, Авито и телефон — не мессенджер', () => {
    expect(chatIdCandidates([
      { kind: 'whatsapp', value: '9161234567' },
      { kind: 'phone', value: '9161234567' },
      { kind: 'telegram', value: 'abc-1' },
      { kind: 'avito', value: 'u2i-x' },
    ]).sort()).toEqual(['79161234567', '89161234567', '9161234567', 'abc-1'].sort())
  })

  it('берётся последний личный чат с каналом; группы мимо', () => {
    expect(pickTarget([
      { channel_id: 'c1', chat_id: '79161234567', chat_type: 'whatsapp', created_at: '2026-12-01T10:00:00Z' },
      { channel_id: 'c2', chat_id: 'abc-1', chat_type: 'telegram', created_at: '2026-12-05T10:00:00Z' },
      { channel_id: 'c3', chat_id: 'g1', chat_type: 'whatsgroup', created_at: '2026-12-06T10:00:00Z' },
      { channel_id: null, chat_id: 'abc-1', chat_type: 'telegram', created_at: '2026-12-07T10:00:00Z' },
    ])).toEqual({ channelId: 'c2', chatId: 'abc-1', chatType: 'telegram' })
    expect(pickTarget([])).toBeNull()
  })

  it('пустое и слишком длинное не отправляется', () => {
    expect(cleanReply('  ')).toBeNull()
    expect(cleanReply(42)).toBeNull()
    expect(cleanReply('x'.repeat(MAX_REPLY + 1))).toBeNull()
    expect(cleanReply(' Добрый день!\r\nЗавтра в 10? ')).toBe('Добрый день!\nЗавтра в 10?')
  })
})
