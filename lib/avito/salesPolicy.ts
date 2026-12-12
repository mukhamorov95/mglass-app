import type { ChatMessage } from './glasmenMessenger'

export type Segment = 'b2b' | 'b2c'
export type Dispatch = { action: 'welcome' | 'price'; body: string; state: string }
export const normalize = (s: string) => s.trim().replace(/\s+/gu, ' ')

export function greeting(segment: Segment, text: string) {
  const name = segment === 'b2b' ? 'GLASMEN' : 'M-Glass'
  const start = 'Здравствуйте! Я Иван, виртуальный помощник ' + name + '. '
  if (!/ст[её]кл|ст[её]кол|зеркал|душев|перегород|витрин|двер|полк|фасад|скинал|огражд[её]н|триплекс|столешниц/i.test(text))
    return start + 'Подскажите, какое изделие вам нужно?'

  // Только для выбора вопроса. В смету размеры отсюда не переносятся.
  const pair = /\d\s*(?:мм|см|м)?\s*(?:[x×х*/]|на)\s*\d/i.test(text)
  const width = /ширин[а-яё]*\s*[:=—-]?\s*\d|\d\s*(?:мм|см|м)?\s*(?:в\s+)?ширин/i.test(text)
  const height = /высот[а-яё]*\s*[:=—-]?\s*\d|\d\s*(?:мм|см|м)?\s*(?:в\s+)?высот/i.test(text)
  const round = /кругл|диаметр|[ø⌀]/i.test(text)
  const diameter = /(?:диаметр[а-яё]*|[ø⌀])\s*[:=—-]?\s*\d|\d\s*(?:мм|см|м)?\s*(?:в\s+)?диаметр/i.test(text)
  if (!pair && !diameter && !(width && height)) {
    if (round) return start + 'Какой нужен диаметр?'
    if (width) return start + 'Какая нужна высота?'
    if (height) return start + 'Какая нужна ширина?'
    return start + 'Подскажите примерные ширину и высоту. Можно прислать эскиз.'
  }
  if (segment === 'b2b' && !/\d+\s*(?:зеркал|ст[её]кол|детал|полок|фасад|шт|лист|издели)|(?:^|[^а-яё])одн[ауо](?![а-яё])/i.test(text))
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
  // Статус заказа, повреждения и отказ не должны запускать приветствие или цену.
  if (/уже\s+(?:купил|заказал)|не\s+(?:нужно(?:\s+(?:больше\s+)?писать|[.! ,]*$)|интересует(?:[.! ,]*$)|беспокойте)|где\s+(?:мой\s+|наш\s+)?заказ|статус\s+заказ|разбит|треснул|поврежд|возврат|не\s+отвечайте/i.test(text)) return null
  const age = now - Date.parse(first.at)
  if (age > (welcome ? 86400000 : 1800000)) return null
  return { action: welcome ? 'price' as const : 'welcome' as const, text }
}
