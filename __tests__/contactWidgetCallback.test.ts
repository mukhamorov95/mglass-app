import { createRequire } from 'node:module'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const pbx = vi.hoisted(() => ({ configured: true, call: vi.fn() }))
vi.mock('@/lib/onlinepbx', () => ({ isOnlinePbxConfigured: () => pbx.configured, onlinePbxDefaultExt: () => '100', onlinePbxCall: pbx.call }))

import { callbackWindow, type CallbackHours } from '@/lib/contactWidget/callbackHours'
import { startCallback } from '@/lib/contactWidget/startCallback'

const widget = createRequire(import.meta.url)('../public/w/contact.js') as {
  inviteDue: (o: Record<string, unknown>) => boolean
  doneText: (r: unknown) => { title: string; text: string }
}

// Как в Envybox на mglass.pro 09.12: пн–пт 9–18, сб 9–17, вс выходной.
const HOURS: CallbackHours = { 1: ['09:00', '18:00'], 2: ['09:00', '18:00'], 3: ['09:00', '18:00'], 4: ['09:00', '18:00'], 5: ['09:00', '18:00'], 6: ['09:00', '17:00'] }
const msk = (iso: string) => new Date(iso + '+03:00')

describe('часы обратного звонка (Москва)', () => {
  it('среда 10:00 — звоним', () => {
    expect(callbackWindow(msk('2026-12-09T10:00:00'), HOURS)).toEqual({ open: true })
  })
  it('среда 18:00 ровно — уже закрыто, перезвоним завтра с 09:00', () => {
    const w = callbackWindow(msk('2026-12-09T18:00:00'), HOURS)
    expect(w).toMatchObject({ open: false, label: 'завтра с 09:00' })
    if (!w.open) expect(w.opensAt?.toISOString()).toBe('2026-12-10T06:00:00.000Z')
  })
  it('рано утром — сегодня с 09:00', () => {
    expect(callbackWindow(msk('2026-12-09T07:30:00'), HOURS)).toMatchObject({ open: false, label: 'сегодня с 09:00' })
  })
  it('суббота 17:30 — в понедельник: воскресенье выходной', () => {
    expect(callbackWindow(msk('2026-12-12T17:30:00'), HOURS)).toMatchObject({ open: false, label: 'в понедельник с 09:00' })
  })
  it('нет ни одного рабочего дня — без обещания', () => {
    expect(callbackWindow(msk('2026-12-09T10:00:00'), {})).toEqual({ open: false, opensAt: null, label: null })
  })
})

function fakeSvc(settings: Record<string, unknown> | null, extension: string | null = null) {
  const notes: { deal_id: number; text: string }[] = []
  const svc = {
    from: (table: string) => {
      if (table === 'deals' || table === 'users') {
        const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: table === 'deals' ? { manager_id: 'manager' } : { pbx_ext: extension } }) }
        return q
      }
      if (table === 'site_callback_settings') {
        const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: settings, error: null }) }
        return q
      }
      return { insert: async (row: { deal_id: number; text: string }) => { notes.push(row); return { error: null } } }
    },
  }
  return { notes, svc: svc as never }
}

describe('startCallback — «Перезвоните мне» через АТС', () => {
  beforeEach(() => { pbx.configured = true; pbx.call.mockReset() })

  it('выключено в настройке — не звоним', async () => {
    const { svc, notes } = fakeSvc({ enabled: false, call_first: '5200', hours: HOURS })
    expect(await startCallback(svc, '+7 900 123-45-67', 1, msk('2026-12-09T10:00:00'))).toEqual({ status: 'off' })
    expect(pbx.call).not.toHaveBeenCalled()
    expect(notes).toHaveLength(0)
  })

  it('в рабочее время — АТС звонит тому, кто в настройке, заметка в сделке', async () => {
    pbx.call.mockResolvedValue({ ok: true, body: { status: '1' } })
    const { svc, notes } = fakeSvc({ enabled: true, call_first: ' 5200 ', hours: HOURS })
    expect(await startCallback(svc, '+7 900 123-45-67', 42, msk('2026-12-09T10:00:00'))).toEqual({ status: 'calling' })
    expect(pbx.call).toHaveBeenCalledWith('+7 900 123-45-67', '100')
    expect(notes[0]).toMatchObject({ deal_id: 42 })
    expect(notes[0].text).toContain('АТС соединяет')
  })

  it('сначала вызывает назначенного менеджера', async () => {
    pbx.call.mockResolvedValue({ ok: true, body: { status: '1' } })
    const { svc } = fakeSvc({ enabled: true, call_first: '5200', hours: HOURS }, '101')
    await startCallback(svc, '+7 900 123-45-67', 42, msk('2026-12-09T10:00:00'))
    expect(pbx.call).toHaveBeenCalledWith('+7 900 123-45-67', '101')
  })

  it('после неопределённого ответа показывает ожидание и не повторяет вызов', async () => {
    pbx.call.mockRejectedValueOnce(Object.assign(new Error('timeout'), { name: 'PbxDeliveryUnknown' }))
    const { svc, notes } = fakeSvc({ enabled: true, call_first: '5200', hours: HOURS }, '103')
    const result = await startCallback(svc, '+7 000 000-00-00', 42, msk('2026-12-09T10:00:00'), 5)
    expect(result.status).toBe('pending')
    expect(widget.doneText({callback:result}).text).toContain('проверяем статус')
    expect(notes[0].text).toContain('заявка №5 · доб. 103')
    expect(pbx.call).toHaveBeenCalledTimes(1)
  })

  it('воскресенье — не звоним, клиенту говорим когда', async () => {
    const { svc, notes } = fakeSvc({ enabled: true, call_first: '5200', hours: HOURS })
    expect(await startCallback(svc, '+7 900 123-45-67', 42, msk('2026-12-13T12:00:00'))).toEqual({ status: 'closed', label: 'завтра с 09:00' })
    expect(pbx.call).not.toHaveBeenCalled()
    expect(notes[0].text).toContain('вне рабочего времени')
  })

  it('АТС отказала или упала — failed, причина в заметке', async () => {
    pbx.call.mockResolvedValueOnce({ ok: false, body: { status: '0', comment: 'from not found' } })
    const a = fakeSvc({ enabled: true, call_first: '5200', hours: HOURS })
    expect(await startCallback(a.svc, '+7 900 123-45-67', 7, msk('2026-12-09T10:00:00'))).toEqual({ status: 'failed' })
    expect(a.notes[0].text).toContain('from not found')
    pbx.call.mockRejectedValueOnce(new Error('timeout'))
    const b = fakeSvc({ enabled: true, call_first: '5200', hours: HOURS })
    expect(await startCallback(b.svc, '+7 900 123-45-67', 7, msk('2026-12-09T10:00:00'))).toEqual({ status: 'failed' })
  })
})

describe('приглашение виджета — когда показывать', () => {
  const base = { now: 100_000, firstSeen: 0, pages: 1, delaySec: 30, exit: false, scrollRatio: 0.5, scrollable: true, path: '/', skip: [], typing: false, panelOpen: false, shownAt: 0, leadAt: 0 }
  it('30 с на сайте и прокрутка 40 % — показываем', () => expect(widget.inviteDue(base)).toBe(true))
  it('раньше 30 с — нет', () => expect(widget.inviteDue({ ...base, now: 20_000 })).toBe(false))
  it('без прокрутки, но вторая страница — да', () => expect(widget.inviteDue({ ...base, scrollRatio: 0, pages: 2 })).toBe(true))
  it('без прокрутки на первой странице — нет', () => expect(widget.inviteDue({ ...base, scrollRatio: 0.1 })).toBe(false))
  it('показывали 3 дня назад — нет, 8 дней назад — да', () => {
    const day = 86_400_000
    expect(widget.inviteDue({ ...base, now: 10 * day, firstSeen: 10 * day - 60_000, shownAt: 7 * day })).toBe(false)
    expect(widget.inviteDue({ ...base, now: 10 * day, firstSeen: 10 * day - 60_000, shownAt: 2 * day })).toBe(true)
  })
  it('уже оставил номер, печатает в форме, открыл виджет сам, страница в исключениях — нет', () => {
    expect(widget.inviteDue({ ...base, leadAt: 50_000 })).toBe(false)
    expect(widget.inviteDue({ ...base, typing: true })).toBe(false)
    expect(widget.inviteDue({ ...base, panelOpen: true })).toBe(false)
    expect(widget.inviteDue({ ...base, path: '/3d-proekt', skip: ['/3d-proekt'] })).toBe(false)
  })
  it('уход со страницы — после 10 с, без условия прокрутки', () => {
    expect(widget.inviteDue({ ...base, exit: true, now: 12_000, scrollRatio: 0 })).toBe(true)
    expect(widget.inviteDue({ ...base, exit: true, now: 5_000 })).toBe(false)
  })
})

describe('окно после заявки', () => {
  it('АТС звонит — «Соединяем»', () => expect(widget.doneText({ ok: true, callback: { status: 'calling' } }).title).toBe('Соединяем'))
  it('вне часов — когда перезвоним', () => expect(widget.doneText({ ok: true, callback: { status: 'closed', label: 'завтра с 09:00' } }).text).toBe('Сейчас мы не на связи. Перезвоним завтра с 09:00.'))
  it('звонок выключен или ответ пустой — обычная заявка', () => expect(widget.doneText({ ok: true }).text).toBe('Менеджер перезвонит на этот номер.'))
})
