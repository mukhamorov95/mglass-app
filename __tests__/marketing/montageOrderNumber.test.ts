import { describe, it, expect, vi } from 'vitest'
vi.mock('@/lib/supabase-service', () => ({ createServiceClient: () => ({}) }))
import { orderNumberOf } from '@/lib/montageMedia'

describe('orderNumberOf — номер заказа кадра монтажа', () => {
  it('берёт номер из своей подписи', () => {
    expect(orderNumberOf({ caption: 'Номер заказа #0875-2' })).toBe('0875-2')
  })
  it('без подписи — из сообщения, на которое кадр прислан ответом', () => {
    expect(orderNumberOf({ reply_to_message: { message_id: 1, text: 'Время 10:00 Номер заказа №5895-1 Бригада' } })).toBe('5895-1')
  })
  it('своя подпись важнее ответа', () => {
    expect(orderNumberOf({ caption: '#1111', reply_to_message: { message_id: 1, text: '#2222' } })).toBe('1111')
  })
  it('нет номера нигде — null', () => {
    expect(orderNumberOf({ reply_to_message: { message_id: 1, text: 'спасибо' } })).toBeNull()
  })
})
