import { requireVlad, vladDb } from '@/lib/vlad/vladClient'
import { parseCard } from '@/app/vlad/personal-brand/model'

const prefix = 'producer:card:'
const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
const unavailable = () => reply({ error: 'Не удалось связаться с личной базой. Попробуйте ещё раз.' }, 503)

export async function GET(req: Request) {
  const gate = await requireVlad(req)
  if (!gate.ok) return reply({ error: gate.error }, gate.status)
  const db = vladDb()
  if (!db) return unavailable()
  const { data, error } = await db
    .from('vlad_settings')
    .select('key,value')
    .like('key', prefix + '%')
    .order('key')
  if (error || !data) return unavailable()
  const cards = data.map((row) => parseCard(row.value))
  if (cards.some((c, i) => !c || !c.id || prefix + c.id !== data[i].key)) return unavailable()
  return reply({ cards })
}

export async function POST(req: Request) {
  const gate = await requireVlad(req)
  if (!gate.ok) return reply({ error: gate.error }, gate.status)
  if (req.headers.get('content-type')?.split(';')[0] !== 'application/json')
    return reply({ error: 'Нужен JSON' }, 415)
  const card = parseCard(await req.json().catch(() => null))
  if (!card) return reply({ error: 'Проверьте название, ссылки и целые неотрицательные показатели.' }, 400)
  const db = vladDb()
  if (!db) return unavailable()
  const value = { ...card, id: card.id || crypto.randomUUID(), rev: card.rev + 1 }
  const key = prefix + value.id
  const table = db.from('vlad_settings')
  const query = card.id
    ? table.update({ value }).eq('key', key).eq('value->>rev', String(card.rev))
    : table.insert({ key, value })
  const { data, error } = await query.select('key').maybeSingle()
  if (error) return unavailable()
  if (!data)
    return reply({ error: 'Карточка уже изменилась. Скопируйте свой текст и откройте свежую версию.' }, 409)
  return reply({ card: value })
}
