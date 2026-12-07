// Заявка Envybox (обратный звонок, чат на mglass.pro) → строка site_leads.
// Точный формат вебхука Envybox у нас не задокументирован, поэтому разбор терпимый:
// ищем телефон, имя и комментарий по распространённым ключам на верхнем уровне и во
// вложенных объектах. Сырой пакет всегда лежит в inbound_events — если разбор промахнётся,
// заявку можно поднять оттуда. Чистая функция под тестами.

import { phoneKey } from '@/lib/b2c/phoneKey'

const PHONE = /^(phone|tel|telephone|phone_number|client_phone|телефон)$/i
const NAME = /^(name|client_name|fio|имя)$/i
const COMMENT = /^(comment|message|text|question|комментарий|сообщение)$/i
const PAGE = /^(page|url|page_url|referer|referrer|site)$/i

type Found = { phone?: string; name?: string; comment?: string; page?: string }

function walk(v: unknown, acc: Found, depth: number) {
  if (!v || typeof v !== 'object' || depth > 3) return
  for (const [k, raw] of Object.entries(v as Record<string, unknown>)) {
    if (raw && typeof raw === 'object') { walk(raw, acc, depth + 1); continue }
    if (raw === null || raw === undefined) continue
    const s = String(raw).trim()
    if (!s) continue
    if (!acc.phone && PHONE.test(k) && phoneKey(s)) acc.phone = s
    else if (!acc.name && NAME.test(k)) acc.name = s.slice(0, 120)
    else if (!acc.comment && COMMENT.test(k)) acc.comment = s.slice(0, 2000)
    else if (!acc.page && PAGE.test(k)) acc.page = s.slice(0, 300)
  }
}

export type EnvyboxLead = { name: string; phone: string; comment: string; context: string; source: 'envybox' }

export function parseEnvybox(body: unknown): EnvyboxLead | null {
  const acc: Found = {}
  walk(body, acc, 0)
  if (!acc.phone) return null
  return {
    name: acc.name ?? '',
    phone: acc.phone,
    comment: acc.comment ?? '',
    context: acc.page ? `Envybox · ${acc.page}` : 'Envybox',
    source: 'envybox',
  }
}

// Тело приходит JSON или формой — превращаем в объект одинаково.
export function bodyToObject(contentType: string | null, text: string): unknown {
  if ((contentType ?? '').includes('application/json')) {
    try { return JSON.parse(text) } catch { return null }
  }
  const params = new URLSearchParams(text)
  const out: Record<string, string> = {}
  for (const [k, v] of params) out[k] = v
  if (Object.keys(out).length) return out
  try { return JSON.parse(text) } catch { return null }
}
