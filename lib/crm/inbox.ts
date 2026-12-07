// «Входящие»: чистые помощники для экрана и API (без React и без БД — тестируются).

export type InboxRow = {
  id: number
  name: string | null
  segment: 'b2c' | 'b2b'
  owner_user_id: string | null
  last_kind: string | null
  last_channel: string | null
  last_direction: 'in' | 'out' | null
  last_author_kind: string | null
  last_text: string | null
  last_at: string | null
  last_out_at: string | null
  waiting_since: string | null
  unanswered: number
}

export type WaitLevel = 'none' | 'ok' | 'warn' | 'late'

// Стандарт первого ответа — 15 минут (не жёстко): до 15 — серый, 15–30 — жёлтый, дольше — красный.
export function waitLevel(waitingSince: string | null, now: number = Date.now()): WaitLevel {
  if (!waitingSince) return 'none'
  const min = (now - new Date(waitingSince).getTime()) / 60000
  if (min < 15) return 'ok'
  if (min < 30) return 'warn'
  return 'late'
}

export function waitLabel(waitingSince: string | null, now: number = Date.now()): string {
  if (!waitingSince) return ''
  const min = Math.max(0, Math.floor((now - new Date(waitingSince).getTime()) / 60000))
  if (min < 60) return `${min} мин`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h} ч ${min % 60} мин`
  return `${Math.floor(h / 24)} дн`
}

// Ждущие ответа — сверху (дольше всех ждёт — первым), дальше по последнему событию.
export function sortInbox<T extends Pick<InboxRow, 'waiting_since' | 'last_at'>>(rows: T[]): T[] {
  const t = (s: string | null) => (s ? new Date(s).getTime() : 0)
  return [...rows].sort((a, b) => {
    if (!!a.waiting_since !== !!b.waiting_since) return a.waiting_since ? -1 : 1
    if (a.waiting_since && b.waiting_since) return t(a.waiting_since) - t(b.waiting_since)
    return t(b.last_at) - t(a.last_at)
  })
}

export const CHANNEL_LABEL: Record<string, string> = {
  whatsapp: 'WhatsApp', telegram: 'Telegram', max: 'Max', avito: 'Авито',
  phone: 'Звонок', site: 'Сайт', email: 'Почта',
}
