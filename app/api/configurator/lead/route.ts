import { type NextRequest } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { sendMessage, type InlineKeyboard } from '@/lib/telegram'
import { withCors, corsPreflight } from '@/lib/configurator/cors'
import { parseLead } from '@/lib/configurator/leadPayload'
import { acceptSiteLead } from '@/lib/contactWidget/acceptSiteLead'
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

  const body = await req.json().catch(() => null)
  const parsed = parseLead(body)
  if (parsed.kind === 'bot') return withCors({ ok: true })
  if (parsed.kind === 'invalid') return withCors({ error: parsed.error }, { status: 400 })

  const result = await acceptSiteLead(createServiceClient(), parsed.row, parsed.config, ip, body?.callback_request_id)
    .catch(() => ({ kind: 'storage_failed' as const }))
  if (result.kind === 'key_conflict') return withCors({ error: 'Отправьте новую заявку.' }, { status: 409 })
  if (result.kind === 'storage_failed') {
    await notifyOwners(parsed.message + '\n⚠️ Заявка не сохранена в CRM')
    return withCors({ error: 'Не удалось сохранить заявку. Попробуйте позже.' }, { status: 503 })
  }
  const { id: leadId, deal, callback, repeated } = result
  const crmPending = !deal?.ready

  const keyboard: InlineKeyboard = []
  if (parsed.config && leadId) keyboard.push([{ text: 'Открыть расчёт', url: appUrl(`/calculator/build?lead=${leadId}`) }])
  if (deal) keyboard.push([{ text: deal.created ? `Сделка №${deal.dealId}` : `Сделка №${deal.dealId} (клиент уже был)`, url: appUrl(`/crm/deal/${deal.dealId}`) }])
  const callbackLine = callback?.status === 'calling' ? '\n☎️ АТС уже соединяет менеджера с клиентом'
    : callback?.status === 'pending' ? '\n☎️ Запрос отправлен, проверяем статус звонка по журналу АТС'
    : callback?.status === 'failed' ? '\n⚠️ АТС не смогла позвонить — перезвоните вручную'
    : callback?.status === 'closed' ? `\n🌙 Вне рабочего времени — клиенту обещано: ${callback.label ?? 'в рабочее время'}` : ''
  if (!repeated) await notifyOwners(parsed.message + callbackLine + (crmPending ? '\n⚠️ Доставка в CRM ожидает повтора: сделка, задача или ответственный ещё не подтверждены' : ''), keyboard.length ? keyboard : undefined)
  return withCors({ ok: true, ...(callback ? { callback } : {}), ...(crmPending ? { crm_pending: true } : {}) })
}

// Форма живёт на другом домене — браузер шлёт предварительный запрос.
export async function OPTIONS() { return corsPreflight() }
