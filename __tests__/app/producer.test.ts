import { describe, it, expect, vi, beforeEach } from 'vitest'
import { crew, draft, formats, parseCard, shots, speech, talking } from '@/app/vlad/personal-brand/model'
import { GET, POST } from '@/app/api/vlad/personal-brand/route'

const { requireVlad, vladDb } = vi.hoisted(() => ({ requireVlad: vi.fn(), vladDb: vi.fn() }))
vi.mock('@/lib/vlad/vladClient', () => ({ requireVlad, vladDb }))
const card = { ...draft(), title: 'Пример', metrics: [0, null, null, null, null, null] }
const saved = { ...card, id: 'example', rev: 1 }
const req = (body?: unknown) =>
  new Request(
    'https://example.test/api/vlad/personal-brand',
    body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {},
  )
const db = {
  from: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(),
  like: vi.fn().mockReturnThis(),
  order: vi.fn(),
  insert: vi.fn().mockReturnThis(),
  update: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  maybeSingle: vi.fn(),
}
beforeEach(() => {
  vi.clearAllMocks()
  requireVlad.mockResolvedValue({ ok: true })
  vladDb.mockReturnValue(db)
})
describe('Личный продюсер', () => {
  it.each([401, 403])('отказывает до чтения и записи при %s', async (status) => {
    requireVlad.mockResolvedValue({ ok: false, status, error: 'Нет доступа' })
    expect((await GET(req())).status).toBe(status)
    expect((await POST(req(card))).status).toBe(status)
    expect(vladDb).not.toHaveBeenCalled()
  })
  it('показывает только карточки с правильным ключом и различает ноль и неизвестное', async () => {
    db.order.mockResolvedValueOnce({ data: [{ key: 'producer:card:example', value: saved }] })
    const r = await GET(req())
    expect(db.like).toHaveBeenCalledWith('key', 'producer:card:%')
    expect(r.headers.get('cache-control')).toContain('no-store')
    expect(await r.json()).toEqual({ cards: [saved] })
    db.order.mockResolvedValueOnce({ data: [{ key: 'other', value: saved }] })
    expect((await GET(req())).status).toBe(503)
  })
  it('проверяет ввод до записи', async () => {
    for (const bad of [
      { url: 'javascript:void(0)' },
      { source: 'https://disk.yandex.ru.example.org' },
      { id: 'test' },
      { rev: 1 },
      { title: ' ' },
      { ready: ['extra'] },
      { metrics: [-1, 0, 0, 0, 0, 0] },
    ]) {
      expect((await POST(req({ ...card, ...bad }))).status).toBe(400)
    }
    expect(vladDb).not.toHaveBeenCalled()
  })
  it('сохраняет только разрешённые поля под новым ключом', async () => {
    db.maybeSingle.mockResolvedValueOnce({ data: { key: 'ok' } })
    const { card: result } = await (await POST(req({ ...card, owner: 'unknown' }))).json()
    expect(result.id).toBeTruthy()
    expect(result.rev).toBe(1)
    expect(result.owner).toBeUndefined()
    expect(db.insert).toHaveBeenCalledWith({ key: 'producer:card:' + result.id, value: result })
  })
  it('не перезаписывает правки из другой вкладки', async () => {
    db.maybeSingle.mockResolvedValueOnce({ data: null })
    expect((await POST(req(saved))).status).toBe(409)
    expect(db.eq).toHaveBeenCalledWith('key', 'producer:card:example')
    expect(db.eq).toHaveBeenCalledWith('value->>rev', '1')
  })
  it('исключает снятое и не просит присылать документы', () => {
    expect(crew(['После'])).not.toContain('После —')
    expect(crew(shots.filter((x) => x !== 'Чертёж'))).toBe('')
    expect(parseCard({ ...card, source: 'https://disk.yandex.ru/client/disk/example' })).toBeTruthy()
  })
})

it('сохраняет разговорный формат и выводит только речь без служебных заметок', () => {
  const idea = draft(formats.indexOf(talking))
  expect(idea.format).toBe('Разговорный рилс')
  expect(idea.account).toBe('Личный')
  expect(draft().format).toBe('До и после')
  const script = { ...idea, title: 'Тест', start: ' Начало ', plan: 'Пример.\nИтог.', note: 'Пауза' }
  expect(parseCard(script)).toEqual(script)
  expect(speech(script)).toBe('Начало\n\nПример.\nИтог.')
  expect(speech({ ...script, start: '' })).toBe('Пример.\nИтог.')
})
