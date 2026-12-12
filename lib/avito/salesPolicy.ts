import type { ChatMessage } from './glasmenMessenger'

export type Segment = 'b2b' | 'b2c'
export type Dispatch = { action: 'welcome' | 'price'; body: string; state: string }
export const normalize = (s: string) => s.trim().replace(/\s+/gu, ' ')

export function greeting(segment: Segment, text: string) {
  const name = segment === 'b2b' ? 'GLASMEN' : 'M-Glass'
  const start = 'Здравствуйте! Я Иван, виртуальный помощник ' + name + '. '
  if (!/стек|зеркал|душев|перегород|витрин|двер|полк|фасад|скинал|огражден|\d{2}/i.test(text))
    return start + 'Подскажите, что хотите заказать?'
  if (!/\d+\s*(?:мм|см|[x×х*/]\s*\d)|(?:ширин|высот|размер)\S*\s*\d/i.test(text)) return start + 'Какие примерно размеры нужны? Можно прислать эскиз.'
  if (segment === 'b2b' && !/\d+\s*(?:зеркал|ст[её]кол|детал|полок|фасад)|шт|штук|колич|одн[ауо]|парти/i.test(text))
    return start + 'Сколько деталей нужно каждого размера?'
  return start + 'Спасибо за детали! Проверим, всё ли есть для расчёта.'
}

export function priceReply(segment: Segment, amount: number) {
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(Math.round(amount * 100))) return null
  const label = segment === 'b2b' ? 'Стоимость изготовления по вашему запросу' : 'Предварительная стоимость по вашему запросу'
  return label + ' — ' + amount.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₽. Прислать подробный расчёт?'
}

// Never price against an incomplete window, a human's conversation or an earlier specification.
export function candidate(messages: ChatMessage[], own: number, since: number, ledger: Dispatch[], now: number) {
  if (!messages.length || messages.length >= 100 || ledger.some(d => d.state !== 'sent' || d.action === 'price')) return null
  const thread = messages.filter(m => !m.isSystem)
  const first = thread[0]
  if (!first || first.authorId === own || !(Date.parse(first.at) >= since && Date.parse(first.at) <= now)) return null
  const outs = thread.filter(m => m.authorId === own)
  const welcome = ledger.find(d => d.action === 'welcome')
  if (welcome ? outs.length !== 1 || outs[0].text !== welcome.body : outs.length > 0) return null
  const incoming = thread.filter(m => m.authorId !== own)
  if (incoming.some(m => m.authorId !== first.authorId || !m.text || m.text.length >= 2000 || /^\[/.test(m.text))) return null
  const text = incoming.map(m => m.text).join('\n')
  if (/ваканси|резюме|ищу работу|зарплат|сотрудничеств|предлагаем|продвижени|отпис|не пишите|не актуаль|неактуаль|передумал|отмен|не надо|жалоб|рекламаци|менеджер|оператор|человек[а]? в чат|https?:/i.test(text)) return null
  const age = now - Date.parse(first.at)
  if (age > (welcome ? 86400000 : 1800000)) return null
  return { action: welcome ? 'price' as const : 'welcome' as const, text }
}
