import type { AvitoEvent } from '@/lib/b2b/avitoInquiry'
import type { ApplyResult, ApplyOpts } from '@/lib/b2b/avitoInquiryApply'
import type { ApiFail, ApiResult, ChatBrief, ChatMessage } from './glasmenMessenger'

// Агент-опросчик кабинета GLASMEN: сам забирает переписку через официальное API и
// заводит заявки. Браузер не нужен, подтверждения владельца не нужны, его компьютер
// может быть выключен — работает по крону на сервере.
//
// Зачем опрос, а не только вебхук: вебхук приходит, пока подписка жива, и молча
// пропадает (так канал розницы стоял с 19.11 — подписка была, тела сообщений не
// приходили). Опрос видит переписку независимо от подписки, и расхождение «в чате есть,
// у нас нет» закрывается само. Дедуп общий, поэтому два входа друг другу не мешают.
//
// Писать клиенту агент не может: в этом файле нет отправки. Ответ — за человеком, пока
// владелец не включит бота отдельным решением (этап В6).

export type SyncDeps = {
  ownUserId: number
  listChats: (limit: number) => Promise<ApiResult<ChatBrief[]>>
  chatMessages: (chatId: string, limit: number) => Promise<ApiResult<ChatMessage[]>>
  /** Что мы уже знаем об этих чатах: id заявки и время последнего учтённого сообщения. */
  knownChats: (chatIds: string[]) => Promise<Map<string, { id: number; lastAt: string | null }>>
  apply: (ev: Extract<AvitoEvent, { kind: 'in' | 'out' }>, opts: ApplyOpts) => Promise<ApplyResult>
  now?: () => Date
}

export type SyncReport = {
  ok: boolean
  fail?: ApiFail
  chats: number            // чатов в кабинете просмотрено
  chatsWithNews: number    // из них с новыми сообщениями
  ourOutreach: number      // чатов пропущено: писали первыми мы, это не заявка
  messages: number         // сообщений применено
  created: number          // новых заявок
  answered: number         // заявок, отмеченных отвеченными (ответил человек в чате)
  reopened: number
  duplicates: number
  errors: string[]
}

/** Сообщения, которых мы ещё не учитывали. `since` — время последнего учтённого. */
export function newMessages(msgs: ChatMessage[], since: string | null): ChatMessage[] {
  const fresh = since ? msgs.filter(m => m.at > since) : msgs
  // Системные записи («пользователь создал чат») состояния заявки не меняют, а вот
  // пустое сообщение с фото — меняет: клиент прислал чертёж.
  return fresh.filter(m => !m.isSystem)
}

/**
 * Чат, который начали мы сами, — не заявка. В кабинете лежат вперемешку оба вида: там,
 * где мы продавец, первым всегда пишет клиент; там, где мы покупатель у чужого
 * объявления, первыми пишем мы. Без этой проверки агент заводил заявку на любое
 * ответное сообщение продавца — так в список попал чат про красную икру.
 *
 * Судим только когда видим начало чата. Выборка пришла ровно на лимит — значит могла
 * быть обрезана, а какой конец отдаёт API (старый или новый), не задано: в этом случае
 * чат считаем клиентским. Ошибиться в сторону лишней заявки дешевле, чем потерять
 * настоящую.
 */
export function startedByUs(msgs: ChatMessage[], ownUserId: number, limit: number): boolean {
  if (msgs.length >= limit) return false
  const first = msgs.find(m => !m.isSystem)
  return !!first && first.authorId === ownUserId
}

/** Сообщение API → событие заявки. Автор — мы или клиент, больше вариантов нет. */
export function toEvent(m: ChatMessage, ownUserId: number, itemId: number | null): Extract<AvitoEvent, { kind: 'in' | 'out' }> {
  return {
    kind: m.authorId === ownUserId ? 'out' : 'in',
    msgId: m.msgId,
    chatId: m.chatId,
    itemId,
    text: m.text,
    at: m.at,
  }
}

/**
 * Нужно ли звонить в Telegram по этому сообщению. Догон старой переписки применяется
 * молча: 20 уведомлений о чатах недельной давности — это не уведомления, это шум,
 * после которого перестают смотреть на все.
 */
export function shouldNotify(at: string, now: Date, freshMinutes: number): boolean {
  return new Date(at).getTime() >= now.getTime() - freshMinutes * 60_000
}

export async function syncGlasmenChats(
  deps: SyncDeps,
  opts: { chats?: number; messagesPerChat?: number; freshMinutes?: number } = {},
): Promise<SyncReport> {
  const now = deps.now ?? (() => new Date())
  const freshMinutes = opts.freshMinutes ?? 180
  const rep: SyncReport = {
    ok: true, chats: 0, chatsWithNews: 0, ourOutreach: 0, messages: 0,
    created: 0, answered: 0, reopened: 0, duplicates: 0, errors: [],
  }

  const chats = await deps.listChats(opts.chats ?? 50)
  if (!chats.ok) return { ...rep, ok: false, fail: chats.fail }
  rep.chats = chats.value.length
  if (!rep.chats) return rep

  const known = await deps.knownChats(chats.value.map(c => c.chatId))

  for (const chat of chats.value) {
    const seen = known.get(chat.chatId) ?? null
    // В чате ничего нового с прошлого раза — не тратим запрос на его сообщения.
    if (seen && chat.lastAt && seen.lastAt && chat.lastAt <= seen.lastAt) continue

    const perChat = opts.messagesPerChat ?? 50
    const msgs = await deps.chatMessages(chat.chatId, perChat)
    if (!msgs.ok) {
      // Один недоступный чат не останавливает обход; отказ доступа — останавливает,
      // потому что он относится ко всему кабинету, а не к этому чату.
      if (msgs.fail.kind === 'no_access' || msgs.fail.kind === 'not_configured') {
        return { ...rep, ok: false, fail: msgs.fail }
      }
      rep.errors.push(`${chat.chatId}: сообщения не прочитаны`)
      continue
    }

    if (startedByUs(msgs.value, deps.ownUserId, perChat)) { rep.ourOutreach++; continue }

    const fresh = newMessages(msgs.value, seen?.lastAt ?? null)
    if (!fresh.length) continue
    rep.chatsWithNews++

    for (const m of fresh) {
      const ev = toEvent(m, deps.ownUserId, chat.itemId)
      const r = await deps.apply(ev, {
        notify: shouldNotify(m.at, now(), freshMinutes),
        hint: { contactName: chat.contactName, listing: chat.listing },
      })
      rep.messages++
      if (r.kind === 'created') rep.created++
      else if (r.kind === 'reopened') rep.reopened++
      else if (r.kind === 'duplicate') rep.duplicates++
      else if (r.kind === 'out' && r.marked === 'answered') rep.answered++
      else if (r.kind === 'db-error') rep.errors.push(`${chat.chatId}: ${r.message}`)
    }
  }

  return rep
}
