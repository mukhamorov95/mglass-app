// График напоминаний замолчавшему клиенту (решение владельца 08.12.2026):
// на 2-й, 5-й, 8-й и 14-й рабочий день после последнего сообщения клиента.
// Рабочие дни — пн–пт по Москве; праздники не учитываем.
export const FOLLOWUP_BUSINESS_DAYS = [2, 5, 8, 14] as const

export const FOLLOWUP_TEXTS = [
  'Здравствуйте! Задача ещё актуальна? Подскажите, что осталось уточнить, и передам менеджеру на расчёт.',
  'Добрый день! Напомню о себе: если душевая или зеркало ещё нужны — напишите, поможем.',
  'Здравствуйте! Если сейчас не до этого — подскажите, когда удобнее вернуться к вопросу, напишу в нужный момент.',
  'Добрый день! Последний раз напомню о себе: понадобится стекло или зеркало — пишите сюда, всё сохранено.',
] as const

const MSK = 3 * 3_600_000

function mskDay(ms: number): Date {
  const d = new Date(ms + MSK)
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
}

// Сколько рабочих дней прошло: считаем будние дни после дня `from` до дня `to` включительно.
export function businessDaysBetween(fromMs: number, toMs: number): number {
  const start = mskDay(fromMs)
  const end = mskDay(toMs)
  let n = 0
  for (let d = new Date(start.getTime() + 86_400_000); d <= end; d = new Date(d.getTime() + 86_400_000)) {
    const wd = d.getUTCDay()
    if (wd !== 0 && wd !== 6) n++
  }
  return n
}

// Какое напоминание пора отправить: индекс в FOLLOWUP_TEXTS или null.
export function dueFollowup(sentCount: number, lastClientMs: number, nowMs: number): number | null {
  if (sentCount >= FOLLOWUP_BUSINESS_DAYS.length) return null
  return businessDaysBetween(lastClientMs, nowMs) >= FOLLOWUP_BUSINESS_DAYS[sentCount] ? sentCount : null
}
