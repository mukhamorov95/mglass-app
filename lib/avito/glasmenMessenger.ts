import { glasmenToken, glasmenUserId, isGlasmenApiConfigured } from './glasmen'

// Мессенджер кабинета GLASMEN через официальное API Авито: список чатов и сообщения.
// Нужно для агента-опросчика (cron), который забирает переписку сам — без браузера,
// без окон подтверждения и без участия владельца.
//
// Только чтение. Отправки здесь нет намеренно: писать клиенту B2B бот не вправе до
// отдельного «да» владельца (этап В6 маршрута docs/avito-b2b/INQUIRY_ROUTE.md).

export type ApiFail =
  | { kind: 'not_configured' }                    // нет ключей — агент не настроен
  | { kind: 'no_access'; status: number; body: string }  // тариф без Messenger API / ключ без права
  | { kind: 'error'; status: number; body: string }

export type ApiResult<T> = { ok: true; value: T } | { ok: false; fail: ApiFail }

export type ChatBrief = {
  chatId: string
  itemId: number | null
  contactName: string | null
  listing: string | null
  lastAt: string | null       // ISO времени последнего сообщения в чате
}

export type ChatMessage = {
  msgId: string
  chatId: string
  authorId: number
  text: string
  at: string                  // ISO
  isSystem: boolean
}

const BASE = 'https://api.avito.ru'

async function call<T>(path: string): Promise<ApiResult<T>> {
  if (!isGlasmenApiConfigured()) return { ok: false, fail: { kind: 'not_configured' } }
  let token: string
  try {
    token = await glasmenToken()
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    // 403 на выдаче токена — ключ есть, права нет: это не «ключа нет».
    const status = /\b(\d{3})\b/.exec(msg)?.[1]
    return { ok: false, fail: { kind: status === '403' ? 'no_access' : 'error', status: Number(status ?? 0), body: msg } }
  }
  // Авито отдаёт разовые 500/502/503 (08.12 — «ошибка API (500)») и рвёт соединение; через
  // пару секунд тот же запрос проходит. Один повтор, чтобы такой сбой не считался падением.
  const get = () => fetch(`${BASE}${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) })
  let res: Response
  try {
    res = await get()
    if (res.status >= 500) { await new Promise(r => setTimeout(r, 2000)); res = await get() }
  } catch {
    await new Promise(r => setTimeout(r, 2000))
    try { res = await get() } catch (e) {
      return { ok: false, fail: { kind: 'error', status: 0, body: e instanceof Error ? e.message : String(e) } }
    }
  }
  if (!res.ok) {
    const body = plainBody(await res.text())
    // 403 и 404 на мессенджере — обычно тариф без Messenger API, а не поломка кода.
    const kind: ApiFail['kind'] = res.status === 403 || res.status === 404 ? 'no_access' : 'error'
    return { ok: false, fail: { kind, status: res.status, body } }
  }
  return { ok: true, value: await res.json() as T }
}

// Тело ошибки бывает HTML-страницей балансировщика: в Telegram (parse_mode HTML) она ломала
// всё сообщение («Unsupported start tag "!doctype"», 05.12). Оставляем только текст.
export function plainBody(t: string): string {
  return t.replace(/<[^>]*>/g, ' ').replace(/[<>&]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400)
}

const iso = (sec: unknown): string | null =>
  typeof sec === 'number' && sec > 0 ? new Date(sec * 1000).toISOString() : null

type RawChat = {
  id?: string
  updated?: number
  users?: { id: number; name?: string }[]
  context?: { value?: { id?: number; title?: string } }
  last_message?: { created?: number }
}

/** Последние чаты кабинета, свежие сверху. limit — сколько вернуть (Авито отдаёт до 100). */
export async function listChats(limit = 50): Promise<ApiResult<ChatBrief[]>> {
  const userId = glasmenUserId()
  if (!userId) return { ok: false, fail: { kind: 'not_configured' } }
  const r = await call<{ chats?: RawChat[] }>(
    `/messenger/v2/accounts/${userId}/chats?limit=${Math.min(Math.max(limit, 1), 100)}&chat_types=u2i`)
  if (!r.ok) return r
  const chats = (r.value.chats ?? []).flatMap(c => {
    if (!c.id) return []
    const other = (c.users ?? []).find(u => u.id !== userId)
    return [{
      chatId: c.id,
      itemId: typeof c.context?.value?.id === 'number' ? c.context.value.id : null,
      contactName: other?.name?.trim().slice(0, 120) || null,
      listing: c.context?.value?.title?.trim().slice(0, 200) || null,
      lastAt: iso(c.last_message?.created) ?? iso(c.updated),
    }]
  })
  return { ok: true, value: chats }
}

type RawMessage = {
  id?: string
  author_id?: number
  created?: number
  type?: string
  content?: { text?: string }
}

/** Сообщения чата, от старых к новым. */
export async function chatMessages(chatId: string, limit = 50): Promise<ApiResult<ChatMessage[]>> {
  const userId = glasmenUserId()
  if (!userId) return { ok: false, fail: { kind: 'not_configured' } }
  const r = await call<{ messages?: RawMessage[] }>(
    `/messenger/v3/accounts/${userId}/chats/${encodeURIComponent(chatId)}/messages/?limit=${Math.min(Math.max(limit, 1), 100)}`)
  if (!r.ok) return r
  return { ok: true, value: parseMessages(r.value.messages ?? [], chatId) }
}

/**
 * Разбор ответа API в наши сообщения. Чистая функция — покрыта тестами.
 * Нетекстовые сообщения (фото, файл, системное) не выбрасываем: клиент прислал чертёж —
 * это событие в чате, и заявка должна о нём знать, даже если текста в нём нет.
 */
export function parseMessages(raw: RawMessage[], chatId: string): ChatMessage[] {
  const out: ChatMessage[] = []
  for (const m of raw) {
    const at = iso(m.created)
    if (!at) continue
    const text = (m.content?.text ?? '').trim().slice(0, 2000)
    const kind = m.type ?? 'text'
    const isSystem = m.author_id == null || m.author_id === 0 || kind === 'system' || kind === 'deleted'
    out.push({
      msgId: m.id || `${chatId}|${m.created}|${text.slice(0, 80)}`,
      chatId,
      authorId: m.author_id ?? 0,
      text: text || (kind === 'image' ? '[фото]' : kind === 'file' ? '[файл]' : ''),
      at,
      isSystem,
    })
  }
  return out.sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0)
}

export function failText(f: ApiFail): string {
  if (f.kind === 'not_configured') return 'ключи GLASMEN не заданы (AVITO_GLASMEN_CLIENT_ID / SECRET / USER_ID)'
  if (f.kind === 'no_access') return `нет доступа к мессенджеру (${f.status}): ${plainBody(f.body)}`
  return `ошибка API (${f.status}): ${plainBody(f.body) || 'пустой ответ'}`
}
