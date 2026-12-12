// Ф2: защита ответов Ивана. Чистая логика без сети — покрыта тестами.
// Задача: сделать так, чтобы клиент физически не мог получить выдуманную цену,
// чтобы серия сообщений подряд не порождала серию ответов, и чтобы телефон
// не терялся, если модель его не заметила.

export type DialogMsg = { from: 'client' | 'manager'; text: string }

// Телефон РФ в свободном тексте: +7/8/7 + 10 цифр с любыми разделителями.
export function extractPhone(text: string): string | null {
  const digitsOnly = text.replace(/[^\d+]/g, ' ')
  const m = /(?:\+?7|8)?\s*\(?(\d{3})\)?\s*(\d{3})\s*(\d{2})\s*(\d{2})/.exec(digitsOnly)
  if (!m) return null
  const code = m[1]
  // Не мобильный/городской код — скорее всего это размеры или сумма, а не телефон
  if (code.startsWith('0')) return null
  const digits = `${code}${m[2]}${m[3]}${m[4]}`
  if (/^(\d)\1{9}$/.test(digits)) return null
  return `+7${digits}`
}

// Клиент часто пишет очередью: «привет» / «нужна душевая» / «800 на 2000».
// Отвечать надо один раз на всё сразу — склеиваем хвост подряд идущих реплик.
export function mergeClientBurst(history: DialogMsg[]): DialogMsg[] {
  const out: DialogMsg[] = []
  for (const m of history) {
    const prev = out[out.length - 1]
    if (prev && prev.from === m.from) prev.text = `${prev.text}\n${m.text}`
    else out.push({ ...m })
  }
  return out
}

// Числа, похожие на цену: 4+ цифр либо с явной валютой. Размеры (800, 2000)
// и годы под это не попадают, если рядом нет рубля.
const PRICE_RE = /(\d[\d\s  ]{2,})\s*(?:₽|руб\.?|рублей|р\.)|(?:^|[^\d])(\d{2,3}[\s ]\d{3})(?![\d\s]*(?:мм|см|м\b))/gi

const norm = (s: string) => Number(s.replace(/[^\d]/g, ''))

// Разрешаем только те суммы, что посчитал калькулятор (±1 ₽ на округление),
// и «мелочь» до 3000 ₽ — это доставка/подъём, их модель называет по прайсу.
export function guardPrices(reply: string, allowed: number[]): { text: string; replaced: number } {
  const ok = new Set(allowed.map(a => Math.round(a)))
  let replaced = 0
  const text = reply.replace(PRICE_RE, (full, a: string | undefined, b: string | undefined) => {
    const value = norm(a ?? b ?? '')
    if (!value || value < 3000) return full
    for (const x of ok) if (Math.abs(x - value) <= 1) return full
    replaced++
    return 'уточню точную сумму и напишу'
  })
  return { text, replaced }
}

// Диалог не должен крутиться бесконечно: после этого числа реплик бота
// подключается человек, даже если модель считает, что справляется.
// 17.09.2026: 12 → 6. Бот собирает портрет из четырёх пунктов; не собрал за шесть
// ответов — клиент не идёт по сценарию, дальше разговаривает менеджер.
export const MAX_BOT_REPLIES = 6

export function shouldHandOver(history: DialogMsg[]): boolean {
  return history.filter(m => m.from === 'manager').length >= MAX_BOT_REPLIES
}

// Длина ответа — в длину клиента. Разбор 100 000 переписок продаж (Closeable):
// когда ответ длиннее сообщения клиента на 150+ символов, сделки закрываются реже
// (32% против 37% при сопоставимой длине). У нас клиент пишет в среднем 43 символа,
// бот отвечал 282. Нижняя граница — чтобы на «Да» хватило места на ответ и вопрос.
// 07.12.2026: потолок 220 → 160. У живых менеджеров в WhatsApp медиана 51 знак, среднее 82
// (10 670 исходящих); Ивана выключили за «пустословие» — 1–2 предложения, как у людей.
export const REPLY_MIN = 90
export const REPLY_MAX = 160

export function replyBudget(clientText: string): number {
  const len = clientText.replace(/\s+/g, ' ').trim().length
  return Math.max(REPLY_MIN, Math.min(REPLY_MAX, len + 60))
}

export function countQuestions(text: string): number {
  return (text.match(/\?/g) ?? []).length
}

export function fitsReply(text: string, budget: number): boolean {
  return text.trim().length <= budget && countQuestions(text) <= 1
}

// Последний рубеж, если модель не уложилась даже после просьбы сократить: оставляем
// начальные утверждения, сколько влезает, и ОДИН вопрос — первый по порядку.
export function trimReply(text: string, budget: number): string {
  const sentences = text.replace(/\s+/g, ' ').trim().match(/[^.!?…]+[.!?…]*/g)?.map(s => s.trim()).filter(Boolean) ?? []
  const question = sentences.find(s => s.endsWith('?')) ?? null
  const room = budget - (question ? question.length + 1 : 0)
  const kept: string[] = []
  let size = 0
  for (const s of sentences) {
    if (s.endsWith('?')) continue
    if (size + s.length + (kept.length ? 1 : 0) > room) break
    kept.push(s)
    size += s.length + (kept.length > 1 ? 1 : 0)
  }
  const out = [...kept, ...(question ? [question] : [])].join(' ')
  if (out) return out.length <= budget ? out : out.slice(0, budget - 1).replace(/\s+\S*$/, '') + '…'
  return text.slice(0, budget - 1).replace(/\s+\S*$/, '') + '…'
}

// ── Чистка ответа перед отправкой (07.12.2026) ────────────────────────────────────
// Ивана выключили за «пустословие». Разбор 1660 его ответов (авг–сен 2026): пересказ
// слов клиента («Понял — одна створка глухая, вторая…»), подстраховки («назвать наугад
// не хочу, чтобы не ввести в заблуждение»), один и тот же факт про замер в каждом
// сообщении и дважды — куски служебной разметки вызова инструмента в тексте клиенту.
// Всё это ловит код: просьба в промпте модель не держит.

const SENTENCE_RE = /[^.!?…]+[.!?…]*/g
const splitSentences = (text: string): string[] =>
  text.replace(/\s+/g, ' ').trim().match(SENTENCE_RE)?.map(x => x.trim()).filter(Boolean) ?? []

// Служебная разметка вызова инструмента или JSON в тексте клиенту — режем всё с неё.
const MARKUP_RE = /<\/?(?:parameter|invoke|function_calls|tool_use)\b|\{\s*"[a-z_]+"\s*:|<\/?[a-z_]+>/i

export function stripMarkup(text: string): { text: string; leaked: boolean } {
  const m = MARKUP_RE.exec(text)
  if (!m) return { text, leaked: false }
  return { text: text.slice(0, m.index).trim(), leaked: true }
}

// Вводная-пересказ: «Понял — …», «Принято! …», «Понимаю, …». Как первое предложение
// ответа она ничего не даёт клиенту, кроме его же слов.
const FILLER_START_RE = /^(?:понял[а]?|понимаю|принято|записал[а]?|ясно|логично|отлично|хорошо|супер|спасибо, что)(?=[\s,.!—–-]|$)/i
// Подстраховка вместо ответа.
const HEDGE_RE = /наугад|на глаз|ввести в заблуждени|не хочу (?:называть|гадать)|честно говоря|если честно/i

export function dropFiller(text: string): string {
  const sentences = splitSentences(text)
  if (sentences.length < 2) return text
  const kept = sentences.filter((s, i) => {
    if (s.endsWith('?')) return true
    if (i === 0 && FILLER_START_RE.test(s)) return false
    if (HEDGE_RE.test(s)) return false
    return true
  })
  return kept.length ? kept.join(' ') : text
}

// Сумма в рублях, которую бот уже называл в этом чате (замер 2500 ₽ и т.п.), повторно
// не нужна: предложение с ней убираем, если в ответе остаётся что-то ещё.
const AMOUNT_RE = /(\d[\d\s  ]*\d|\d)\s*(?:₽|руб)/g
const amountsIn = (text: string): number[] =>
  [...text.matchAll(AMOUNT_RE)].map(m => Number(m[1].replace(/[^\d]/g, ''))).filter(n => n > 0)

export function dropRepeatedFacts(text: string, previousBotTexts: string[]): string {
  const said = new Set(previousBotTexts.flatMap(amountsIn))
  if (!said.size) return text
  const sentences = splitSentences(text)
  if (sentences.length < 2) return text
  const kept = sentences.filter(s => s.endsWith('?') || !amountsIn(s).some(a => said.has(a)))
  return kept.length ? kept.join(' ') : text
}

export type PolishResult = { text: string; leaked: boolean; changed: boolean }

// Порядок важен: сначала вырезаем разметку (иначе она попадёт в разбор предложений),
// потом вводные и подстраховки, потом повторы уже сказанного.
export function polishReply(text: string, previousBotTexts: string[] = []): PolishResult {
  const original = text.trim()
  const stripped = stripMarkup(original)
  let out = stripped.text
  if (out) out = dropFiller(out)
  if (out) out = dropRepeatedFacts(out, previousBotTexts)
  return { text: out, leaked: stripped.leaked, changed: out !== original }
}

// Обещания от своего имени (09.12.2026): в тени Иван писал «вернусь до 18:00», «пришлю
// расчёт завтра», «исправлю договор» — сделать это он не может, и срок сорвётся. Правило в
// персоне просит, а здесь код убирает: предложение с таким обещанием заменяется передачей
// менеджеру. «Уточню у менеджера» и «передам менеджеру» — не обещание срока, их не трогаем.
const PROMISE_VERB = /(^|[^а-яё])(верну(сь|ться)|пришл(ю|ём)|наберу|позвоню|перезвоню|свяжусь|исправлю|подготовлю|направлю|отправлю|пересчита(ю|ем)|посчита(ю|ем)|напишу|отпишусь|уточн(?:ю|яю)\s+(?:на\s+производстве|на\s+складе|у\s+производства|остат(?:ок|ки)))([^а-яё]|$)/i
const PROMISE_TIME = /(до\s+\d{1,2}[:.]\d{2}|сегодня\s+до|завтра\s+до|до\s+конца\s+дня|в\s+течение\s+(часа|дня))/i
export const HAND_OVER = 'Это нужно подтвердить у менеджера.'

export function stripPromises(text: string): { text: string; hits: number } {
  const parts = text.match(/[^.!?…]+[.!?…]*\s*/g) ?? [text]
  let hits = 0
  const out: string[] = []
  for (const p of parts) {
    if (PROMISE_VERB.test(p) || PROMISE_TIME.test(p)) {
      hits++
      if (!out.some(o => o.includes(HAND_OVER))) out.push(HAND_OVER + ' ')
      continue
    }
    out.push(p)
  }
  return { text: hits ? out.join('').replace(/\s+/g, ' ').trim() : text, hits }
}
