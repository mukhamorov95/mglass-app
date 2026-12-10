import { type NextRequest } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { sendMessage, type InlineKeyboard } from '@/lib/telegram'
import { withCors, corsPreflight } from '@/lib/configurator/cors'
import { parseLead } from '@/lib/configurator/leadPayload'
import { linkSiteLead, isCallbackLead } from '@/lib/configurator/leadDeal'
import { startCallback, type CallbackStatus } from '@/lib/contactWidget/startCallback'
import { appUrl } from '@/lib/appUrl'

// Заявка с публичного сайта. Путь /api/configurator/ уже открыт в middleware —
// поэтому форма на стороннем домене может сюда постучаться без авторизации.
//
// Два адресата намеренно: строка в базе (чтобы лид не пропал, если Telegram лёг)
// и сообщение владельцу (чтобы его кто-то увидел сегодня, а не при разборе базы).
// Лид, который лежит только в таблице, повторяет ошибку с чертежами в цехе:
// данные есть, до человека не доходят.

const LIMIT_PER_HOUR = 12
const hits = new Map<string, number[]>()

function rateLimited(ip: string): boolean {
  const now = Date.now(), hourAgo = now - 3_600_000
  const list = (hits.get(ip) ?? []).filter(t => t > hourAgo)
  if (list.length >= LIMIT_PER_HOUR) { hits.set(ip, list); return true }
  list.push(now); hits.set(ip, list)
  if (hits.size > 500) for (const [k, v] of hits) if (!v.some(t => t > hourAgo)) hits.delete(k)
  return false
}

async function notifyOwners(text: string, keyboard?: InlineKeyboard) {
  if (!process.env.TELEGRAM_BOT_TOKEN) return
  try {
    const svc = createServiceClient()
    const { data: owners } = await svc.from('users').select('id').in('role', ['admin', 'ceo']).eq('active', true)
    const ids = (owners ?? []).map(o => (o as { id: string }).id)
    if (!ids.length) return
    const { data: links } = await svc.from('telegram_users').select('telegram_id').in('user_id', ids)
    const chats = new Set((links ?? []).map(l => (l as { telegram_id?: number }).telegram_id).filter((n): n is number => typeof n === 'number'))
    await Promise.allSettled([...chats].map(chat => sendMessage(chat, text, keyboard)))
  } catch { /* уведомление никогда не роняет приём заявки */ }
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  if (rateLimited(ip)) {
    return withCors({ error: 'Слишком много заявок. Попробуйте позже.' }, { status: 429 })
  }

  const parsed = parseLead(await req.json().catch(() => null))
  if (parsed.kind === 'bot') return withCors({ ok: true })
  if (parsed.kind === 'invalid') return withCors({ error: parsed.error }, { status: 400 })

  let leadId: number | null = null
  let deal: { dealId: number; created: boolean } | null = null
  let callback: CallbackStatus | null = null
  try {
    const svc = createServiceClient()
    // Supabase не бросает исключение на ошибку вставки, а возвращает её —
    // без этой проверки заявка терялась бы из базы молча. Телефон в лог не пишем.
    const { data, error } = await svc.from('site_leads').insert({ ...parsed.row, ip, config: parsed.config }).select('id').single()
    if (error) console.error('[configurator/lead] site_leads insert:', error.message)
    else leadId = Number(data.id)
    // Каждая заявка с сайта заводит сделку у нас (3D — решение 11 от 02.10, остальные — 09.12).
    if (leadId) {
      try { deal = await linkSiteLead(svc, leadId, parsed.row) }
      catch { console.error('[configurator/lead] CRM delivery failed', { leadId }) }
    }
    // «Перезвоните мне» (В2): звоним до уведомления — клиент ждёт звонка, а не сообщения владельцу.
    if (isCallbackLead(parsed.row.source)) callback = await startCallback(svc, parsed.row.phone, deal?.dealId ?? null, new Date(), leadId ?? undefined)
  } catch {
    // База недоступна — заявку всё равно доставим сообщением, а не потеряем.
  }

  const keyboard: InlineKeyboard = []
  if (parsed.config && leadId) keyboard.push([{ text: 'Открыть расчёт', url: appUrl(`/calculator/build?lead=${leadId}`) }])
  if (deal) keyboard.push([{ text: deal.created ? `Сделка №${deal.dealId}` : `Сделка №${deal.dealId} (клиент уже был)`, url: appUrl(`/crm/deal/${deal.dealId}`) }])
  const callbackLine = callback?.status === 'calling' ? '\n☎️ АТС уже соединяет менеджера с клиентом'
    : callback?.status === 'pending' ? '\n☎️ Запрос отправлен, проверяем статус звонка по журналу АТС'
    : callback?.status === 'failed' ? '\n⚠️ АТС не смогла позвонить — перезвоните вручную'
    : callback?.status === 'closed' ? `\n🌙 Вне рабочего времени — клиенту обещано: ${callback.label ?? 'в рабочее время'}` : ''
  await notifyOwners(parsed.message + callbackLine + (deal ? '' : '\n⚠️ Заявка не привязана к сделке CRM'), keyboard.length ? keyboard : undefined)

  if (!leadId) return withCors({ error: 'Не удалось сохранить заявку. Попробуйте позже.' }, { status: 503 })
  return withCors(callback ? { ok: true, callback } : { ok: true })
}

// Форма живёт на другом домене — браузер шлёт предварительный запрос.
export async function OPTIONS() { return corsPreflight() }
