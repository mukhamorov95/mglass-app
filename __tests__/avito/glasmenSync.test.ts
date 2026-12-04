import { describe, it, expect } from 'vitest'
import { parseMessages, type ChatMessage, type ApiResult, type ChatBrief } from '@/lib/avito/glasmenMessenger'
import { newMessages, toEvent, shouldNotify, startedByUs, syncGlasmenChats } from '@/lib/avito/glasmenSync'
import type { ApplyResult, ApplyOpts } from '@/lib/b2b/avitoInquiryApply'
import type { AvitoEvent } from '@/lib/b2b/avitoInquiry'

// Выдуманный id кабинета: настоящий в репозиторий не кладём.
const OWN = 100000001

const msg = (over: Partial<ChatMessage> = {}): ChatMessage => ({
  msgId: 'm1', chatId: 'c1', authorId: 777, text: 'привет', at: '2026-12-03T10:00:00.000Z', isSystem: false, ...over,
})

describe('разбор ответа API мессенджера', () => {
  it('сообщения приходят в порядке времени, системные помечены', () => {
    const out = parseMessages([
      { id: 'b', author_id: 777, created: 1764762000, content: { text: 'второе' } },
      { id: 'a', author_id: 777, created: 1764758400, content: { text: 'первое' } },
      { id: 's', author_id: 0, created: 1764758300, type: 'system', content: {} },
    ], 'c1')
    expect(out.map(m => m.msgId)).toEqual(['s', 'a', 'b'])
    expect(out.find(m => m.msgId === 's')!.isSystem).toBe(true)
  })

  it('сообщение без текста не теряется: фото — это событие в чате', () => {
    const out = parseMessages([{ id: 'p', author_id: 777, created: 1764758400, type: 'image', content: {} }], 'c1')
    expect(out).toHaveLength(1)
    expect(out[0].text).toBe('[фото]')
    expect(out[0].isSystem).toBe(false)
  })

  it('сообщение без времени отбрасывается — его некуда поставить в истории', () => {
    expect(parseMessages([{ id: 'x', author_id: 777, content: { text: 'без времени' } }], 'c1')).toEqual([])
  })

  it('id не пришёл — ключ дедупа собирается из чата, времени и начала текста', () => {
    const [m] = parseMessages([{ author_id: 777, created: 1764758400, content: { text: 'без id' } }], 'c7')
    expect(m.msgId).toBe('c7|1764758400|без id')
  })
})

describe('что считать новым', () => {
  it('берём строго то, что позже последнего учтённого', () => {
    const msgs = [msg({ msgId: 'a', at: '2026-12-01T10:00:00.000Z' }), msg({ msgId: 'b', at: '2026-12-03T10:00:00.000Z' })]
    expect(newMessages(msgs, '2026-12-01T10:00:00.000Z').map(m => m.msgId)).toEqual(['b'])
    expect(newMessages(msgs, null).map(m => m.msgId)).toEqual(['a', 'b'])
  })

  it('системные записи состояние заявки не меняют', () => {
    expect(newMessages([msg({ isSystem: true })], null)).toEqual([])
  })
})

describe('чат начали мы сами', () => {
  it('первым пишет наш кабинет — это не заявка', () => {
    expect(startedByUs([msg({ authorId: OWN }), msg({ msgId: 'm2', authorId: 777 })], OWN, 50)).toBe(true)
  })

  it('первым пишет клиент — заявка', () => {
    expect(startedByUs([msg({ authorId: 777 }), msg({ msgId: 'm2', authorId: OWN })], OWN, 50)).toBe(false)
  })

  it('системная запись первой не считается: смотрим на первого человека', () => {
    const msgs = [msg({ msgId: 's', authorId: 0, isSystem: true }), msg({ authorId: OWN })]
    expect(startedByUs(msgs, OWN, 50)).toBe(true)
  })

  it('выборка пришла на лимит — начала чата мы не видим, не отсекаем', () => {
    const msgs = [msg({ authorId: OWN }), msg({ msgId: 'm2', authorId: OWN })]
    expect(startedByUs(msgs, OWN, 2)).toBe(false)
  })

  it('пустой чат заявкой не считается и ничего не ломает', () => {
    expect(startedByUs([], OWN, 50)).toBe(false)
  })
})

describe('кто автор', () => {
  it('наш user_id — исходящее, чужой — входящее', () => {
    expect(toEvent(msg({ authorId: OWN }), OWN, 1).kind).toBe('out')
    expect(toEvent(msg({ authorId: 777 }), OWN, 1).kind).toBe('in')
  })
})

describe('когда звонить в Telegram', () => {
  const now = new Date('2026-12-03T12:00:00.000Z')
  it('свежее сообщение — уведомляем', () => {
    expect(shouldNotify('2026-12-03T11:30:00.000Z', now, 180)).toBe(true)
  })
  it('догон недельной переписки применяется молча', () => {
    expect(shouldNotify('2026-11-27T11:00:00.000Z', now, 180)).toBe(false)
  })
})

describe('обход кабинета', () => {
  const chat = (over: Partial<ChatBrief> = {}): ChatBrief => ({
    chatId: 'c1', itemId: 10, contactName: 'Клиент', listing: 'Резка стекла', lastAt: '2026-12-03T10:00:00.000Z', ...over,
  })
  const okChats = (v: ChatBrief[]): Promise<ApiResult<ChatBrief[]>> => Promise.resolve({ ok: true, value: v })

  it('чат без новых сообщений не запрашивается вовсе', async () => {
    let asked = 0
    const rep = await syncGlasmenChats({
      ownUserId: OWN,
      listChats: () => okChats([chat()]),
      chatMessages: () => { asked++; return Promise.resolve({ ok: true, value: [] }) },
      knownChats: async () => new Map([['c1', { id: 5, lastAt: '2026-12-03T10:00:00.000Z' }]]),
      apply: async () => ({ kind: 'touched', id: 5 }),
    })
    expect(asked).toBe(0)
    expect(rep.chatsWithNews).toBe(0)
    expect(rep.ok).toBe(true)
  })

  it('новое сообщение клиента создаёт заявку', async () => {
    const seen: { ev: Extract<AvitoEvent, { kind: 'in' | 'out' }>; opts: ApplyOpts }[] = []
    const rep = await syncGlasmenChats({
      ownUserId: OWN,
      now: () => new Date('2026-12-03T10:05:00.000Z'),
      listChats: () => okChats([chat()]),
      chatMessages: () => Promise.resolve({ ok: true, value: [msg({ text: '224 шт' })] }),
      knownChats: async () => new Map(),
      apply: async (ev, opts) => { seen.push({ ev, opts }); return { kind: 'created', id: 7, tier: 'large' } as ApplyResult },
    })
    expect(rep.created).toBe(1)
    expect(seen[0].ev.text).toBe('224 шт')
    expect(seen[0].opts.notify).toBe(true)
    // Имя и объявление берём из списка чатов — лишнего запроса в API не делаем.
    expect(seen[0].opts.hint).toEqual({ contactName: 'Клиент', listing: 'Резка стекла' })
  })

  it('чат, где первыми писали мы, заявку не заводит', async () => {
    let applied = 0
    const rep = await syncGlasmenChats({
      ownUserId: OWN,
      listChats: () => okChats([chat({ listing: 'Красная икра форели' })]),
      chatMessages: () => Promise.resolve({ ok: true, value: [
        msg({ authorId: OWN, text: 'здравствуйте, ещё в наличии?' }),
        msg({ msgId: 'm2', authorId: 777, text: 'да, есть' }),
      ] }),
      knownChats: async () => new Map(),
      apply: async () => { applied++; return { kind: 'created', id: 1, tier: null } as ApplyResult },
    })
    expect(applied).toBe(0)
    expect(rep.created).toBe(0)
    expect(rep.ourOutreach).toBe(1)
    expect(rep.chatsWithNews).toBe(0)
    expect(rep.ok).toBe(true)
  })

  it('отказ доступа ко всему кабинету останавливает обход и возвращается наружу', async () => {
    const rep = await syncGlasmenChats({
      ownUserId: OWN,
      listChats: () => Promise.resolve({ ok: false, fail: { kind: 'no_access', status: 403, body: 'forbidden' } }),
      chatMessages: () => Promise.resolve({ ok: true, value: [] }),
      knownChats: async () => new Map(),
      apply: async () => ({ kind: 'duplicate' }),
    })
    expect(rep.ok).toBe(false)
    expect(rep.fail?.kind).toBe('no_access')
    expect(rep.created).toBe(0)
  })

  it('сломанный один чат не роняет обход остальных', async () => {
    const rep = await syncGlasmenChats({
      ownUserId: OWN,
      listChats: () => okChats([chat({ chatId: 'bad' }), chat({ chatId: 'good' })]),
      chatMessages: id => id === 'bad'
        ? Promise.resolve({ ok: false, fail: { kind: 'error', status: 500, body: 'oops' } })
        : Promise.resolve({ ok: true, value: [msg({ chatId: 'good' })] }),
      knownChats: async () => new Map(),
      apply: async () => ({ kind: 'created', id: 1, tier: null }),
    })
    expect(rep.errors).toHaveLength(1)
    expect(rep.created).toBe(1)
    expect(rep.ok).toBe(true)
  })

  it('повторный прогон тех же сообщений ничего не дублирует', async () => {
    const rep = await syncGlasmenChats({
      ownUserId: OWN,
      listChats: () => okChats([chat()]),
      chatMessages: () => Promise.resolve({ ok: true, value: [msg()] }),
      knownChats: async () => new Map(),
      apply: async () => ({ kind: 'duplicate' }),
    })
    expect(rep.duplicates).toBe(1)
    expect(rep.created).toBe(0)
  })
})
