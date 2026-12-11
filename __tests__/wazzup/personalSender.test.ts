import { afterEach, expect, it, vi } from 'vitest'
import { personalChannels, personalSender, submitByPhone } from '@/lib/wazzup'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('binds only the configured user and rejects ambiguous or inactive lines', () => {
  const phone = '79000000001'
  vi.stubEnv('CRM_PERSONAL_SENDER', 'owner:' + phone)
  expect(personalSender('owner')).toBe(phone)
  expect(personalSender('another')).toBeNull()
  const active = { plainId: phone, state: 'active' }
  expect(personalChannels([
    { ...active, transport: 'whatsapp', channelId: 'w' },
    { ...active, transport: 'tgapi', channelId: 't' },
    { ...active, transport: 'max', channelId: 'm1' },
    { ...active, transport: 'max', channelId: 'm2' },
    { ...active, transport: 'tgapi', state: 'blocked', channelId: 'blocked' },
    { ...active, transport: 'whatsapp', plainId: '79000000002', channelId: 'other' },
  ], phone)).toEqual({ whatsapp: 'w', telegram: 't' })
})

it.each(['whatsapp','telegram','max'] as const)('addresses a first %s message by customer phone', async chatType => {
  const mock = vi.fn().mockResolvedValue(Response.json({ messageId: 'id' }))
  vi.stubGlobal('fetch', mock)
  await submitByPhone('chosen', chatType, '79000000002', 'draft', 'unique')
  const payload = JSON.parse(mock.mock.calls[0][1].body)
  expect(payload).toEqual({ channelId: 'chosen', chatType, text: 'draft', crmMessageId: 'unique',
    [chatType === 'whatsapp' ? 'chatId' : 'phone']: '79000000002' })
})
