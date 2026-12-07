// Карточка клиента во «Входящих» (макет 08.12): имя, «Что сейчас», скрытие паспортных данных.
// Чистые правила — без запросов; экран и тесты берут их отсюда.

/** Имя, которое не имя: «Пропущенный …», «Входящий звонок», голый номер, «Wazzup …», «Без имени». */
const NOT_A_NAME = /^(пропущенн|входящ|исходящ|звонок|новый контакт|контакт\b|без имени|wazzup|\+?\d[\d\s()-]{6,}$)/i

export function cleanName(name: string | null | undefined): string | null {
  const t = (name ?? '').trim()
  return t && !NOT_A_NAME.test(t) ? t : null
}

/** Паспорт в сообщении: слово «паспорт» рядом с серией/номером или формат «серия NNNN номер NNNNNN». */
const PASSPORT_NUM = /\b\d{2}\s?\d{2}\s*(?:№|номер|н\.)?\s*\d{6}\b/i
const SERIES_NUM = /серия\s*\d{2}\s?\d{2}[\s,]*(?:№|номер|н\.)\s*\d{6}/i
export function hasPassport(text: string | null | undefined): boolean {
  if (!text) return false
  return SERIES_NUM.test(text) || (/паспорт/i.test(text) && PASSPORT_NUM.test(text))
}

export type NowTone = 'red' | 'amber' | 'plain'
export type NowLine = { tone: NowTone; title: string; detail: string | null }

export type NowInput = {
  state: 'missed' | 'waiting' | 'none' | string | null
  waitingNew: boolean
  waitText: string | null
  ballDays: number | null
  task: { title: string; due: string; late: boolean } | null
  aiNext: string | null
}

const clip = (s: string, n = 140) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }

/** Одна строка «что сделать с клиентом сейчас». Порядок — по срочности: пропущенный → ждёт ответа → просроченное дело → мяч у клиента → дело → сводка. */
export function nowLine(i: NowInput): NowLine {
  const quote = i.waitText && !hasPassport(i.waitText) ? `«${clip(i.waitText)}»` : i.waitText ? 'Клиент прислал паспортные данные' : null
  if (i.state === 'missed') return { tone: 'red', title: 'Пропущенный звонок — перезвонить', detail: quote }
  if (i.state === 'waiting') return { tone: 'amber', title: i.waitingNew ? 'Новый клиент ждёт ответа' : 'Клиент ждёт ответа', detail: quote ?? i.aiNext }
  if (i.task?.late) return { tone: 'red', title: `Просрочено: ${i.task.title}`, detail: `срок был ${i.task.due}` }
  if (i.ballDays != null) return { tone: 'amber', title: `Мяч у клиента ${i.ballDays} дн. — напомнить о себе`, detail: i.aiNext }
  if (i.task) return { tone: 'plain', title: i.task.title, detail: i.task.due }
  if (i.aiNext) return { tone: 'plain', title: i.aiNext, detail: 'из ИИ-сводки' }
  return { tone: 'plain', title: 'Ничего не горит', detail: 'Поставьте напоминание, чтобы клиент не потерялся' }
}
