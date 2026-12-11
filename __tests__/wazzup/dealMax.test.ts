import { afterEach, expect, it, vi } from 'vitest'
import { activeMaxChannel, maxPhone, submitMax } from '@/lib/wazzup'

afterEach(() => vi.unstubAllGlobals())

it('sends the edited text only on explicit submit', async () => {
  const mock = vi.fn().mockResolvedValueOnce(Response.json([{ transport: 'max', state: 'active', channelId: 'test' }]))
    .mockResolvedValueOnce(Response.json({ messageId: 'test-message' }))
  vi.stubGlobal('fetch', mock)
  const channel = await activeMaxChannel()
  expect(mock.mock.calls).toHaveLength(1)
  expect(mock.mock.calls[0][1].method).toBeUndefined()
  expect(await submitMax(channel, maxPhone('8 (900) 000-00-00'), 'После правки', 'test-id')).toBe('test-message')
  expect(JSON.parse(mock.mock.calls[1][1].body)).toEqual({ channelId: 'test', chatType: 'max', phone: '79000000000', text: 'После правки', crmMessageId: 'test-id' })
})
