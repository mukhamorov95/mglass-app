// Секретный адрес Google Календаря в формате iCal (basic.ics) → события в том же виде,
// в каком их отдаёт Calendar API, чтобы разбор карточки (gcalCard.ts) остался один.
// Так же, как книга «Продажи Мгласс» синкается по ссылке «публиковать», календарь
// читается по приватной ссылке — без сервисного аккаунта и OAuth.
//
// Ключ строки — UID без хвоста `@google.com`: он равен id события в Calendar API, и
// перенос по ссылке попадает в те же строки installations, что ручной перенос 15.10.

import type { GcalEventLike } from './gcalCard'

// Склейка перенесённых строк (RFC 5545: продолжение начинается с пробела или табуляции)
function unfold(text: string): string[] {
  const out: string[] = []
  for (const raw of text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')) {
    if (/^[ \t]/.test(raw) && out.length) out[out.length - 1] += raw.slice(1)
    else out.push(raw)
  }
  return out
}

const unescapeText = (v: string) => v
  .replace(/\\\\/g, '\u0000').replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';')
  .replace(/\u0000/g, '\\')

// 20261119T130447Z | 20261120T080000 (с TZID) | 20261120 (VALUE=DATE)
// Смещение зоны не вычисляем: карточке нужна дата выезда, а время в календаре офиса
// (Europe/Moscow) и так местное — разбор берёт из строки первые десять знаков.
function icsDate(value: string): { dateTime?: string; date?: string } | null {
  const d = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value.trim())
  if (!d) return null
  const [, y, m, dd, hh, mi, ss, z] = d
  if (!hh) return { date: `${y}-${m}-${dd}` }
  return { dateTime: `${y}-${m}-${dd}T${hh}:${mi}:${ss}${z ?? ''}` }
}

const utcIso = (value: string) => {
  const d = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?$/.exec(value.trim())
  return d ? `${d[1]}-${d[2]}-${d[3]}T${d[4]}:${d[5]}:${d[6]}.000Z` : null
}

export function eventsFromIcs(text: string): GcalEventLike[] {
  const events: GcalEventLike[] = []
  let cur: Record<string, { value: string; params: string }> | null = null

  for (const line of unfold(text)) {
    if (line === 'BEGIN:VEVENT') { cur = {}; continue }
    if (line === 'END:VEVENT') {
      if (cur) {
        const uid = cur['UID']?.value ?? ''
        const start = cur['DTSTART'] ? icsDate(cur['DTSTART'].value) : null
        if (uid && start) {
          const html = cur['X-ALT-DESC']?.value
          events.push({
            id: uid.replace(/@google\.com$/i, ''),
            summary: cur['SUMMARY']?.value ?? null,
            // Google кладёт в DESCRIPTION текст, а HTML-вид — в X-ALT-DESC. Разбор карточки
            // понимает оба, но таблица в HTML размечена полями, а текст — порядком строк.
            description: html && /<t[rd][\s>]/i.test(html) ? html : (cur['DESCRIPTION']?.value ?? null),
            start,
            updated: cur['LAST-MODIFIED'] ? utcIso(cur['LAST-MODIFIED'].value) : null,
            status: cur['STATUS']?.value?.toLowerCase() ?? null,
          })
        }
      }
      cur = null
      continue
    }
    if (!cur) continue
    const sep = line.indexOf(':')
    if (sep < 0) continue
    const head = line.slice(0, sep)
    const semi = head.indexOf(';')
    const name = (semi < 0 ? head : head.slice(0, semi)).toUpperCase()
    const params = semi < 0 ? '' : head.slice(semi + 1)
    if (cur[name] === undefined) cur[name] = { value: unescapeText(line.slice(sep + 1)), params }
  }
  return events
}
