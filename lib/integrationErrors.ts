// Журнал сбоев интеграций и его сводка для утреннего дайджеста владельцу.
// Запись никогда не роняет вызывающего: нет таблицы (миграция 20261219_integration_errors.sql
// не применена) или нет связи с базой — строка просто не ложится.

import { createServiceClient } from '@/lib/supabase-service'

export async function logIntegrationError(source: string, error: unknown): Promise<void> {
  const text = (error instanceof Error ? error.message : String(error)).slice(0, 500)
  try { await createServiceClient().from('integration_errors').insert({ source, error: text }) } catch {}
}

// Человеческие имена источников для сводки; неизвестный источник показывается как есть.
export const SOURCE_TITLES: Record<string, string> = {
  'pbx-calls-sync': 'Телефония (звонки АТС)',
  'lead-distribution': 'Распределение заявок',
  'avito-glasmen-sync': 'Авито GLASMEN (заявки)',
  'avito-stats': 'Авито (статистика)',
  'avito-triage': 'Авито: ИИ-разметка заявки',
  'crm-amo-link': 'Входящие ↔ amoCRM',
  'crm-project': 'Сообщения и звонки → лента',
  'marketing-daily-stats': 'Цифры маркетинга',
}

export type ErrorRow = { source: string; error: string; at: string }
export type CronState = { job: string; last_ok_at: string | null; last_error_at: string | null }

export type SourceDigest = {
  source: string
  title: string
  count: number
  first: string
  last: string
  lastError: string
  stillFailing: boolean   // последний запуск крона — ошибка (успеха после неё не было)
}

// Сбои за окно, сгруппированные по источнику. Сначала то, что сломано сейчас, потом по числу.
export function digestErrors(rows: ErrorRow[], crons: CronState[]): SourceDigest[] {
  const state = new Map(crons.map(c => [c.job, c]))
  const by = new Map<string, SourceDigest>()
  for (const r of rows) {
    const d = by.get(r.source)
    if (!d) {
      by.set(r.source, { source: r.source, title: SOURCE_TITLES[r.source] ?? r.source, count: 1, first: r.at, last: r.at, lastError: r.error, stillFailing: false })
      continue
    }
    d.count++
    if (r.at < d.first) d.first = r.at
    if (r.at > d.last) { d.last = r.at; d.lastError = r.error }
  }
  for (const d of by.values()) {
    const c = state.get(d.source)
    if (c?.last_error_at && (!c.last_ok_at || c.last_ok_at < c.last_error_at)) d.stillFailing = true
  }
  return [...by.values()].sort((a, b) => Number(b.stillFailing) - Number(a.stillFailing) || b.count - a.count)
}

const msk = (iso: string) => new Date(iso).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const escapeHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
// В тексте ошибки бывает целая HTML-страница (ответ 502 от API) — режем теги и пробелы.
const clean = (t: string) => t.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160)

/** Строки для Telegram (HTML-режим). Пусто — сбоев не было, блок в сводку не идёт. */
export function digestLines(items: SourceDigest[]): string[] {
  if (!items.length) return []
  const out = [`🔌 <b>Интеграции за сутки:</b> сбоев ${items.reduce((s, d) => s + d.count, 0)}`]
  for (const d of items) {
    const a = msk(d.first), b = msk(d.last)
    // «08.12, 17:40–18:40» в пределах дня, иначе обе даты целиком.
    const when = a === b ? a : a.slice(0, 5) === b.slice(0, 5) ? `${a}–${b.slice(-5)}` : `${a} – ${b}`
    const status = d.stillFailing ? '🔴 сломано сейчас' : '🟢 сейчас работает'
    out.push(`   • ${escapeHtml(d.title)}: ${d.count} раз, ${when} · ${status}`)
    out.push(`     ${escapeHtml(clean(d.lastError))}`)
  }
  return out
}
