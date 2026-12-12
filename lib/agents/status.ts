// Статус агента для экрана /admin/agents: работает / молчит / ошибка / выключен.
// Чистые функции — без базы, чтобы покрыть тестами.

import type { AgentDef } from './registry'

export type AgentState = 'ok' | 'stale' | 'error' | 'off' | 'idle' | 'unknown'

export type StatusInput = {
  settings?: { enabled: boolean; last_run_at: string | null; is_running?: boolean } | null
  lastLog?: { level: string; ran_at: string; message: string } | null
  cronRun?: { last_ok_at: string | null; last_error_at: string | null; last_error: string | null } | null
  ivan?: { lastReplyAt: string | null; lastErrorAt: string | null; lastError: string | null; enabled?: boolean; sales?: { channels: string[]; sent: number; review: number; last?: string } | null } | null
}

export type AgentStatus = { state: AgentState; reason: string; lastActivityAt: string | null }

const ts = (s: string | null | undefined) => (s ? Date.parse(s) : NaN)

function latest(...xs: (string | null | undefined)[]): string | null {
  let best: string | null = null
  for (const x of xs) if (x && (!best || ts(x) > ts(best))) best = x
  return best
}

export function hoursAgo(iso: string, now: Date): number {
  return (now.getTime() - ts(iso)) / 3_600_000
}

export function agoLabel(iso: string, now: Date): string {
  const min = Math.max(0, Math.round((now.getTime() - ts(iso)) / 60_000))
  if (min < 1) return 'только что'
  if (min < 60) return `${min} мин назад`
  const h = Math.round(min / 60)
  if (h < 48) return `${h} ч назад`
  return `${Math.round(h / 24)} дн назад`
}

export function computeStatus(def: AgentDef, input: StatusInput, now: Date): AgentStatus {
  const { settings, lastLog, cronRun, ivan } = input
  const lastActivityAt = latest(settings?.last_run_at, lastLog?.ran_at, cronRun?.last_ok_at, ivan?.lastReplyAt)

  if (def.kind === 'background' && def.status === 'agent_settings' && settings && !settings.enabled) {
    return { state: 'off', reason: 'Выключен на этом экране', lastActivityAt }
  }
  // The legacy bot and new Avito sales have independent controls.
  if (def.status === 'ivan' && ivan) {
    const sales = ivan.sales
    if (sales === null) return { state: 'unknown', reason: 'Не удалось проверить режимы Авито', lastActivityAt }
    if (sales) {
      const channels = [
        ivan.enabled && 'общий бот',
        sales.channels.includes('b2b') && 'GLASMEN',
        !ivan.enabled && sales.channels.includes('b2c') && 'M-Glass',
      ].filter(Boolean)
      const mode = channels.length ? 'Разрешены ответы · ' + channels.join(', ') : 'Общий бот и новые чаты выключены'
      const reason = mode + ' · Авито, новые чаты сегодня · отправлено ' + sales.sent
      if (sales.review) return { state: 'error', reason: reason + ' · проверить доставку ' + sales.review, lastActivityAt }
      if (!ivan.enabled) return {
        state: channels.length ? (sales.sent ? 'ok' : 'idle') : 'off',
        reason, lastActivityAt: latest(lastActivityAt,sales.last),
      }
      const legacy = computeStatus(def, { ...input, ivan: { ...ivan, sales: undefined } }, now)
      return { ...legacy, reason: reason + ' · ' + legacy.reason, lastActivityAt: latest(lastActivityAt,sales.last) }
    } else if (ivan.enabled === false) {
      return { state: 'off', reason: 'Общий бот отключён', lastActivityAt }
    }
  }

  // Ошибка свежее последнего успеха
  const errAt = latest(cronRun?.last_error_at, ivan?.lastErrorAt, lastLog?.level === 'error' ? lastLog.ran_at : null)
  const okAt = latest(cronRun?.last_ok_at, ivan?.lastReplyAt, lastLog && lastLog.level !== 'error' ? lastLog.ran_at : null,
    def.status === 'agent_settings' ? settings?.last_run_at : null)
  if (errAt && (!okAt || ts(errAt) > ts(okAt))) {
    const msg = cronRun?.last_error ?? ivan?.lastError ?? lastLog?.message ?? 'ошибка'
    return { state: 'error', reason: `Ошибка ${agoLabel(errAt, now)}: ${msg.slice(0, 160)}`, lastActivityAt }
  }

  if (!lastActivityAt) {
    if (def.kind === 'background') return { state: 'unknown', reason: 'Ещё ни разу не отчитался о работе', lastActivityAt }
    return { state: 'idle', reason: 'Ждёт вызова — ещё не отчитывался', lastActivityAt }
  }

  if (settings?.is_running) return { state: 'ok', reason: 'Работает прямо сейчас', lastActivityAt }

  if (def.kind === 'background' && def.maxQuietHours && hoursAgo(lastActivityAt, now) > def.maxQuietHours) {
    return {
      state: 'stale',
      reason: `Молчит: последний раз ${agoLabel(lastActivityAt, now)}, а должен не реже раза в ${def.maxQuietHours} ч`,
      lastActivityAt,
    }
  }

  if (def.kind !== 'background') {
    return { state: 'ok', reason: `Последний вызов ${agoLabel(lastActivityAt, now)}`, lastActivityAt }
  }
  return { state: 'ok', reason: `Работает, последний раз ${agoLabel(lastActivityAt, now)}`, lastActivityAt }
}

// ── Расписание: следующий запуск по cron-выражению (UTC, как в vercel.json) ──

function parseField(field: string, min: number, max: number): Set<number> {
  const out = new Set<number>()
  for (const part of field.split(',')) {
    const [range, stepStr] = part.split('/')
    const step = stepStr ? Number(stepStr) : 1
    let lo = min, hi = max
    if (range !== '*') {
      const [a, b] = range.split('-')
      lo = Number(a)
      hi = b !== undefined ? Number(b) : (stepStr ? max : lo)
    }
    for (let v = lo; v <= hi; v += step) out.add(v)
  }
  return out
}

/** Ближайшие запуски после now (минутная точность), не дальше horizonHours. */
export function nextRuns(crons: string[], now: Date, limit = 3, horizonHours = 72): Date[] {
  const specs = crons.map(c => {
    const [m, h, dom, mon, dow] = c.trim().split(/\s+/)
    return {
      m: parseField(m, 0, 59), h: parseField(h, 0, 23), dom: parseField(dom, 1, 31),
      mon: parseField(mon, 1, 12), dow: new Set([...parseField(dow, 0, 7)].map(d => d % 7)),
      domAny: dom === '*', dowAny: dow === '*',
    }
  })
  const out: Date[] = []
  const t = new Date(now.getTime())
  t.setUTCSeconds(0, 0)
  t.setUTCMinutes(t.getUTCMinutes() + 1)
  const end = now.getTime() + horizonHours * 3_600_000
  while (t.getTime() <= end && out.length < limit) {
    const hit = specs.some(s => {
      if (!s.m.has(t.getUTCMinutes()) || !s.h.has(t.getUTCHours()) || !s.mon.has(t.getUTCMonth() + 1)) return false
      const domOk = s.dom.has(t.getUTCDate()), dowOk = s.dow.has(t.getUTCDay())
      // как в cron: если заданы оба поля — достаточно одного
      if (s.domAny && s.dowAny) return true
      if (s.domAny) return dowOk
      if (s.dowAny) return domOk
      return domOk || dowOk
    })
    if (hit) out.push(new Date(t.getTime()))
    t.setUTCMinutes(t.getUTCMinutes() + 1)
  }
  return out
}

/** «сегодня 11:00» / «завтра 09:00» / «пт 14:00» — по Москве. */
export function mskLabel(d: Date, now: Date): string {
  const msk = (x: Date) => new Date(x.getTime() + 3 * 3_600_000)
  const a = msk(d), b = msk(now)
  const hm = `${String(a.getUTCHours()).padStart(2, '0')}:${String(a.getUTCMinutes()).padStart(2, '0')}`
  const dayDiff = Math.round((Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate())
    - Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate())) / 86_400_000)
  if (dayDiff === 0) return `сегодня ${hm}`
  if (dayDiff === 1) return `завтра ${hm}`
  return `${['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'][a.getUTCDay()]} ${hm}`
}

/** Начало сегодняшнего дня по Москве, в UTC. */
export function mskDayStart(now: Date): Date {
  const off = 3 * 3_600_000
  const m = new Date(now.getTime() + off)
  return new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth(), m.getUTCDate()) - off)
}
