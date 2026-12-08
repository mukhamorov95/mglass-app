// Сверка цифр в ответе модели с цифрами, которые ей дали. Короткие сводки кронов
// (Haiku) иногда переврут число — и оно уходит владельцу в Telegram. Здесь каждая
// цифра ответа ищется среди цифр входа (плюс доли и изменения между ними — так же,
// как в рекомендациях AI Control Center). Чистая функция — ради тестов.

import { unverifiedNumbers } from '@/lib/ai/recEvidence'
import type { Fact } from '@/lib/ai/recommendationTypes'

const NUM = /(\d{1,3}(?:[  ]\d{3})+|\d+(?:[.,]\d+)?)(\s*%)?/g

/** Все числа из текста входа как «факты» для сверки. */
export function factsFromText(source: string): Fact[] {
  const out: Fact[] = []
  let i = 0
  for (const m of source.matchAll(NUM)) {
    const n = Number(m[1].replace(/[  ]/g, '').replace(',', '.'))
    if (!Number.isFinite(n)) continue
    out.push({ id: `n${i++}`, label: m[0], value: n, unit: m[2] ? 'pct' : 'count', period: '', source: 'prompt' })
  }
  return out
}

/** Числа из ответа, которых нет во входе. Пустой массив — всё сходится. */
export function unverifiedInAnswer(answer: string, source: string): string[] {
  // «2–7 дней», «3-5 недель» — сроки, а не данные: диапазон сводим ко второму числу,
  // которое проверка сроков уже пропускает.
  const text = answer.replace(/\d+\s*[-–]\s*(?=\d+\s*(дн|день|дня|дней|недел|мес|час|мин))/gi, '')
  return unverifiedNumbers(text, factsFromText(source))
}

/** Пометка для сообщения владельцу, если модель назвала цифры не из данных. */
export function numberWarning(answer: string, source: string): string | null {
  const bad = unverifiedInAnswer(answer, source)
  return bad.length ? `⚠️ Цифры не из данных, не опирайтесь на них: ${bad.slice(0, 5).join(', ')}` : null
}
