// ИИ-сводка по клиенту (Э1, шаг F) — чистая часть: что модель видит и что из ответа доходит до экрана.
// Модель пишет только смысл переписки. Денег в сводке нет: суммы — из расчётов кодом, рядом,
// а любая сумма, которую модель всё же написала, вырезается здесь (цена = код, не модель).

export type FeedEvent = {
  kind: string
  channel: string | null
  direction: string | null
  author_kind: string | null
  author_name: string | null
  text: string | null
  occurred_at: string
  meta?: Record<string, unknown> | null
}

export type ClientSummary = {
  who: string
  wants: string
  stage: string
  nextStep: string
  risks: string[]
}

/** Сколько последних событий видит модель и сколько символов на событие. */
export const MAX_EVENTS = 80
export const MAX_CHARS = 600

const CH: Record<string, string> = { whatsapp: 'WhatsApp', telegram: 'Telegram', max: 'MAX', avito: 'Авито', phone: 'звонок', site: 'сайт', email: 'почта' }

function stamp(iso: string): string {
  return new Date(iso).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function who(e: FeedEvent): string {
  if (e.author_kind === 'bot') return 'бот'
  if (e.direction === 'in') return 'клиент'
  if (e.author_kind === 'system') return 'система'
  return `менеджер${e.author_name ? ` ${e.author_name}` : ''}`
}

/** Лента клиента в строки для модели: старые сверху, только последние MAX_EVENTS. */
export function buildTranscript(events: FeedEvent[]): { text: string; used: number } {
  const tail = [...events].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at)).slice(-MAX_EVENTS)
  const lines = tail.map(e => {
    const ch = e.channel ? CH[e.channel] ?? e.channel : ''
    let body: string
    if (e.kind === 'call') {
      const talk = Number((e.meta as { talk_sec?: number } | null)?.talk_sec ?? 0)
      body = e.direction === 'in'
        ? (talk > 0 ? `входящий звонок, разговор ${talk} с` : 'пропущенный входящий звонок')
        : (talk > 0 ? `исходящий звонок, разговор ${talk} с` : 'исходящий звонок, не дозвонились')
    } else {
      body = (e.text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_CHARS) || '(без текста)'
    }
    return `[${stamp(e.occurred_at)}${ch ? ` · ${ch}` : ''}] ${who(e)}: ${body}`
  })
  return { text: lines.join('\n'), used: tail.length }
}

const MONEY = /\d[\d\s.,]*\s*(?:₽|руб(?:\.|лей|ля|ль)?|р\.|тыс\.?\s*(?:₽|руб\.?|р\.)?|k\b|к\b)/giu

/** Суммы из текста модели убираются: деньги показывает код из расчёта, а не пересказ. */
export function stripMoney(s: string): string {
  return s.replace(MONEY, 'сумма — в расчёте').replace(/\s{2,}/g, ' ').trim()
}

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? stripMoney(v).slice(0, max) : ''
}

/** Ответ модели → то, что можно показать. Пустое и посторонние поля отбрасываются. */
export function cleanSummary(input: unknown): ClientSummary | null {
  if (!input || typeof input !== 'object') return null
  const o = input as Record<string, unknown>
  const s: ClientSummary = {
    who: str(o.who, 300),
    wants: str(o.wants, 400),
    stage: str(o.stage, 300),
    nextStep: str(o.next_step, 300),
    risks: Array.isArray(o.risks) ? o.risks.map(r => str(r, 200)).filter(Boolean).slice(0, 4) : [],
  }
  return s.wants || s.stage || s.nextStep ? s : null
}
