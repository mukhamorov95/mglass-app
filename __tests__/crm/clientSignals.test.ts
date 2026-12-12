import { describe, expect, it, vi } from 'vitest'
import { isBallText, loadInboxPeople, type InboxRow } from '@/lib/crm/clientSignals'

describe('isBallText — «мяч у клиента» после нашего сообщения', () => {
  it('цена, КП, вопрос — мяч у клиента', () => {
    expect(isBallText('message', 'счет за изготовление стекла по Вашим размерам')).toBe(true)
    expect(isBallText('message', 'Семен, добрый день\nПо стоимости Вы ознакомились ?')).toBe(true)
    expect(isBallText('message', 'как будет время - жду размеры для расчета')).toBe(true)
  })
  it('звонок, смайлик, прощание — не мяч', () => {
    expect(isBallText('call', null)).toBe(false)
    expect(isBallText('message', '❤')).toBe(false)
    expect(isBallText('message', 'Благодарю за обратную связь, ждем.')).toBe(false)
    expect(isBallText('message', 'Ольга,  добрый день! \nВ данный момент закрываю Вашу заявку')).toBe(false)
    expect(isBallText('message', 'Расим, благодарю Вас за обратную связь.')).toBe(false)
  })
  it.each([
    'Уточню у поставщика и вернусь к вам завтра',
    'МЕНЕДЖЕР: Перезвоню завтра утром.',
    'Добрый день! Завтра я перезвоню.',
    'Семен, добрый день! Завтра перезвоним.',
    'Проверю наличие и напишу вам после обеда',
    'Пришлю вам расчёт сегодня',
    'Мы свяжемся с вами завтра',
  ])('не требует ответа клиента на явное обещание: %s', text => {
    expect(isBallText('message', text)).toBe(false)
  })

  it.each([
    'Пришлите размеры, и я вернусь к вам завтра',
    'Я вернусь к вам завтра. Подтвердите адрес доставки.',
    'Если согласуете цену, перезвоню',
    'Отправлю счёт после оплаты аванса.',
    'Перезвоню завтра. Какой цвет фурнитуры вам подходит?',
    'Согласую на производстве и сообщу. Жду ваши размеры.',
    'Клиент сказал: «Перезвоню завтра»',
    'Перезвоню ли я?',
    'Коллеге напишу в чат.',
    'Напишу завтра поставщику.',
    'Перезвоню, когда будете готовы.',
    'Напишу после получения размеров.',
  ])('не исключает запрос клиента или неоднозначную фразу: %s', text => {
    expect(isBallText('message', text)).toBe(true)
  })
})

it('общая выборка для «Сегодня» не помечает обещание менеджера как ожидание ответа от клиента', async () => {
  const row: InboxRow = {
    contact_id: 1, name: null, owner_user_id: null, waiting_since: null, missed_only: false,
    last_in_at: null, last_reply_at: null, last_text: null, last_channel: null,
    last_direction: 'out', last_author_kind: 'manager', last_activity_at: '2026-12-07T08:00:00Z',
    last_kind: 'message', channels: null,
  }
  const rpc = vi.fn().mockResolvedValue({ data: [
    { ...row, last_text: 'Уточню у поставщика и вернусь к вам завтра' },
    { ...row, contact_id: 2, last_text: 'Пришлите размеры, и я вернусь к вам завтра' },
    { ...row, contact_id: 3, last_text: 'Пришлите размеры', last_author_kind: 'bot' },
    { ...row, contact_id: 4, last_direction: 'in', waiting_since: '2026-12-07T08:30:00Z' },
  ], error: null })
  const svc = { rpc } as unknown as Parameters<typeof loadInboxPeople>[0]
  const people = await loadInboxPeople(svc, Date.parse('2026-12-12T08:00:00Z'))
  expect(people.map(({ contact_id, ball, state }) => ({ contact_id, ball, state }))).toEqual([
    { contact_id: 1, ball: false, state: 'none' },
    { contact_id: 2, ball: true, state: 'none' },
    { contact_id: 3, ball: false, state: 'none' },
    { contact_id: 4, ball: false, state: 'waiting' },
  ])
  expect(rpc).toHaveBeenCalledTimes(1)
})
