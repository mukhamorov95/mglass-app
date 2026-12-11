import { NextResponse } from 'next/server'
import { canSeeDeal, requireDealActor } from '@/lib/b2c/dealScope'
import { createServiceClient } from '@/lib/supabase-service'
import { activeMaxChannel, maxPhone, submitMax } from '@/lib/wazzup'

const fail = (error: string, status: number) => NextResponse.json({ error }, { status })

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await requireDealActor()
  if (actor instanceof NextResponse) return actor
  const id = Number((await params).id)
  const body = await req.json().catch(() => null)
  if (!Number.isSafeInteger(id) || id < 1 || typeof body?.text !== 'string' || !body.text.trim() ||
    body.text.length > 4000 || typeof body.phone !== 'string' || !/^[\da-f-]{36}$/i.test(body.requestId ?? '')) {
    return fail('Проверьте текст сообщения (до 4000 символов)', 400)
  }
  const db = createServiceClient()
  const { data: deal } = await db.from('deals').select('manager_id,created_by,system_of_record,phone,contact_id').eq('id', id).maybeSingle()
  if (!deal || !canSeeDeal(actor, deal)) return fail('Сделка недоступна', 404)
  if (deal.system_of_record !== 'app') return fail('Отправка доступна для сделок MGlass', 409)
  const phone = maxPhone(deal.phone ?? '')
  if (!phone || phone !== maxPhone(body.phone)) return fail('Проверьте телефон в карточке и обновите страницу', 409)
  const channel = await activeMaxChannel().catch(() => null)
  if (!channel) return fail('Канал MAX недоступен. Черновик сохранён в поле сообщения.', 503)
  const external_id = [id, actor.userId, body.requestId].join('/')
  const table = () => db.from('activities')
  const item = { deal_id: id, channel: 'max', direction: 'out', author_kind: 'manager', author_name: actor.name,
    author_user_id: actor.userId, occurred_at: new Date().toISOString(), text: body.text.trim() }
  const claim = await table().insert({ ...item, kind: 'task', source: 'crm_max_request', external_id }).select('id').single()
  if (claim.error) {
    if (claim.error.code !== '23505') return fail('Не удалось зарегистрировать отправку', 503)
    const { data } = await table().select('meta,text').eq('source', 'crm_max_request').eq('external_id', external_id).single()
    if (data?.meta?.saved && data.text === item.text) return NextResponse.json({ ok: true })
    return fail('Проверьте историю MAX перед повторной отправкой. Статус предыдущей попытки не подтверждён.', 409)
  }
  let messageId: string
  try { messageId = await submitMax(channel, phone, item.text, body.requestId) }
  catch { return fail('MAX не подтвердил отправку. Проверьте историю в Wazzup.', 502) }
  const saved = await table().upsert({ ...item, ...(deal.contact_id ? { contact_id: deal.contact_id } : {}),
    kind: 'message', source: 'wazzup', external_id: messageId }, { onConflict: 'source,external_id' })
  if (saved.error) return fail('MAX принял сообщение. Запись в ленте пока не подтверждена.', 503)
  await table().update({ meta: { saved: true, messageId } }).eq('id', claim.data.id)
  return NextResponse.json({ ok: true })
}
