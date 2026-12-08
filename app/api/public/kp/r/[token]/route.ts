import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { notifyUser } from '@/lib/b2b/notifyManager'
import { appUrl } from '@/lib/appUrl'
import { parseKpConfig, kpConfigLabel } from '@/lib/kp/configurator'
import { serverQuote } from '@/lib/configurator/serverQuote'
import { clientPriceFrom } from '@/lib/configurator/pricing'

// Розничное КП по ссылке. Логина нет — доступ даёт только токен, поэтому:
//   • наружу уходит только whitelist полей КП, без себестоимости;
//   • вариант клиента из конфигуратора сохраняется с ценой, посчитанной ЗДЕСЬ, а не в браузере;
//   • клиент может согласовать КП или задать вопрос — менеджеру уходит уведомление.

export const dynamic = 'force-dynamic'

const COLS = 'id, number, total, valid_until, manager_id, manager_name, content, created_at, public_opened_at, client_variant, client_response'
type Row = {
  id: number; number: string; total: number | null; valid_until: string | null
  manager_id: string | null; manager_name: string | null; content: Record<string, unknown> | null
  created_at: string; public_opened_at: string | null
  client_variant: Record<string, unknown> | null; client_response: Record<string, unknown> | null
}

async function findByToken(token: string): Promise<Row | null> {
  if (!/^[a-f0-9]{32}$/.test(token)) return null
  const { data } = await createServiceClient().from('commercial_proposals').select(COLS).eq('public_token', token).maybeSingle()
  return (data as Row | null) ?? null
}

type PubItem = { name: string; qty: string | number | null; sum: number | null }
function toPublic(r: Row) {
  const c = r.content ?? {}
  const items: PubItem[] = (Array.isArray(c.items) ? c.items as Record<string, unknown>[] : []).map(it => ({
    name: String(it.name ?? ''),
    qty: (it.qty as string | number | undefined) ?? null,
    sum: Number.isFinite(Number(it.sum)) && String(it.sum ?? '') !== '' ? Number(it.sum) : null,
  })).filter(it => it.name)
  return {
    number: String(c.number ?? r.number ?? ''),
    date: typeof c.date === 'string' ? c.date : r.created_at.slice(0, 10),
    validUntil: typeof c.valid_until === 'string' ? c.valid_until : r.valid_until,
    title: typeof c.title === 'string' ? c.title : null,
    manager: typeof c.manager === 'string' ? c.manager : r.manager_name,
    items,
    total: Number(r.total ?? c.total ?? 0) || null,
    configurator: parseKpConfig(c.configurator),
    variant: r.client_variant,
    response: r.client_response,
  }
}
export type PublicRetailKp = ReturnType<typeof toPublic>

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const kp = await findByToken(token)
  if (!kp) return NextResponse.json({ error: 'Ссылка недействительна' }, { status: 404 })
  if (!kp.public_opened_at) {
    const { error } = await createServiceClient().from('commercial_proposals')
      .update({ public_opened_at: new Date().toISOString() }).eq('id', kp.id)
    if (error) console.error('[public/kp/r] отметка «открыта» не записана', kp.id, error.message)
  }
  return NextResponse.json({ kp: toPublic(kp) }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const kp = await findByToken(token)
  if (!kp) return NextResponse.json({ error: 'Ссылка недействительна' }, { status: 404 })
  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  const at = new Date().toISOString()
  const number = String(kp.content?.number ?? kp.number)
  const svc = createServiceClient()

  if (body.action === 'variant') {
    const config = parseKpConfig(body.config)
    if (!config) return NextResponse.json({ error: 'Некорректный вариант' }, { status: 400 })
    const q = await serverQuote({ ...config, thickness: 8 })
    const price = q.complete ? clientPriceFrom(q.clientTotal) : null
    const variant = { config, price, at }
    const { error } = await svc.from('commercial_proposals').update({ client_variant: variant }).eq('id', kp.id)
    if (error) return NextResponse.json({ error: 'Не удалось сохранить' }, { status: 500 })
    await notifyUser(kp.manager_id,
      `🛁 Клиент сохранил свой вариант по КП № ${number}: ${kpConfigLabel(config)}${price ? `, от ${price.toLocaleString('ru-RU')} ₽` : ''}.\n${appUrl('/kp')}`)
    return NextResponse.json({ ok: true, variant })
  }

  const action = body.action === 'approve' ? 'approve' : body.action === 'question' ? 'question' : null
  if (!action) return NextResponse.json({ error: 'Неизвестное действие' }, { status: 400 })
  const comment = typeof body.comment === 'string' ? body.comment.slice(0, 1000).trim() || null : null
  const response = { action, comment, at }
  const { error } = await svc.from('commercial_proposals').update({ client_response: response }).eq('id', kp.id)
  if (error) return NextResponse.json({ error: 'Не удалось сохранить' }, { status: 500 })
  await notifyUser(kp.manager_id, action === 'approve'
    ? `✅ Клиент согласовал КП № ${number} по ссылке.${comment ? `\n«${comment}»` : ''}\n${appUrl('/kp')}`
    : `❓ Вопрос клиента по КП № ${number}:\n«${comment ?? '—'}»\n${appUrl('/kp')}`)
  return NextResponse.json({ ok: true, response })
}
