// Поле внизу переписки (решение владельца 08.12, как в amo): «Чат» — канал клиента на выбор,
// «Примечание» — запись в карточке для сотрудников, клиенту не уходит. Чистые правила.

export type ChatKind = 'whatsapp' | 'telegram' | 'max' | 'avito' | 'email'
export type ChatOption = { kind: ChatKind; label: string; value: string; viaWazzup: boolean }

const ORDER: ChatKind[] = ['whatsapp', 'telegram', 'max', 'avito', 'email']
const LABEL: Record<ChatKind, string> = { whatsapp: 'WhatsApp', telegram: 'Telegram', max: 'MAX', avito: 'Авито', email: 'Почта' }
const WAZZUP = new Set<ChatKind>(['whatsapp', 'telegram', 'max'])

/** Каналы, куда можно написать клиенту: по одному на вид, в постоянном порядке. */
export function chatOptions(channels: { kind: string; value: string }[]): ChatOption[] {
  const out: ChatOption[] = []
  for (const k of ORDER) {
    const ch = channels.find(c => c.kind === k && c.value?.trim())
    if (ch) out.push({ kind: k, label: LABEL[k], value: ch.value.trim(), viaWazzup: WAZZUP.has(k) })
  }
  return out
}

/** Канал по умолчанию — откуда клиент писал последним, иначе первый доступный. */
export function defaultChat(options: ChatOption[], lastChannel: string | null): ChatKind | null {
  return options.find(o => o.kind === lastChannel)?.kind ?? options[0]?.kind ?? null
}

export const MAX_NOTE = 4000
export function cleanNote(text: unknown): string | null {
  if (typeof text !== 'string') return null
  const t = text.replace(/\r\n/g, '\n').trim()
  return t && t.length <= MAX_NOTE ? t : null
}

/** Письмо открывается в почте сотрудника — приложение ничего не отправляет. */
export function mailtoHref(email: string, body: string): string {
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent('M-Glass')}&body=${encodeURIComponent(body)}`
}
