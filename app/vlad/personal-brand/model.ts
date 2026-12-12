export const stages = [
  'Идея',
  'Съёмка',
  'Монтаж',
  'Описание',
  'На проверке',
  'Опубликовано',
  'Архив',
] as const
export const accounts = ['Личный', 'M-Glass', 'Соавторство', 'YouTube Shorts'] as const
export const shots = ['До', 'Замер', 'Чертёж', 'Монтаж', 'После']
export const talking = {
  title: 'Разговорный рилс',
  start: 'У вас тоже дома есть коробка с проводами, которые жалко выбросить?',
  plan: '0–4 с · Начни с узнаваемой ситуации. Сразу покажи предмет.\n4–10 с · Чем это мешает зрителю?\n10–25 с · Расскажи один случай из своей практики. Оставь живую деталь.\n25–35 с · Дай способ проверить или решить задачу.\n35–40 с · Задай один конкретный вопрос или предложи одно действие.',
}
export const formats = [
  {
    title: 'До и после',
    start: 'Смотрите, где будет край двери. А теперь покажу, что здесь стояло до нас.',
    plan: '0–3 с · Готовая деталь крупно.\n3–8 с · Общий план до монтажа, та же точка.\n8–14 с · Замер и одна пометка на чертеже.\n14–22 с · Монтаж, если есть кадры.\n22–30 с · Тот же ракурс после и проверка в движении. Название ЖК — только с разрешения.',
  },
  {
    title: 'Глаз стекольщика',
    start: 'Я сейчас открою дверь. Смотрите на полотенцесушитель.',
    plan: 'Покажи реальное соседство двух предметов, отметку на замере и ход готовой двери. Если в кадре другой предмет, назови его. Финал — зазор крупно.',
  },
  {
    title: 'Цена решения',
    start: 'Покажу, что нам пришлось поменять ради одной отгрузки.',
    plan: 'Пройди с одним заказом от упаковки до машины. Где пришлось поменять порядок работы? Что пока неудобно? Один вывод своими словами.',
  },
  {
    title: 'Ответ из цеха',
    start: 'А вот из этого куска получится полка? Сейчас приложим чертёж.',
    plan: 'Покажи обезличенный вопрос, целый пригодный для проверки обрезок и реальный размер полки. Сравни, дай честный ответ. Бой и целый остаток разделяй.',
  },
  {
    title: 'За пределами цеха',
    start: 'Что из сегодняшнего рабочего дня я бы рассказал дома за ужином?',
    plan: 'Выбери один настоящий момент и расскажи его на прогулке. Что тебя задело, с чем ты передумал, что хочешь сделать иначе? Личное можно снимать одному.',
  },
  {
    title: 'Нужен совет',
    start: 'Вот тут я пока не придумал, как сделать удобнее. Покажу.',
    plan: 'Сними одну задачу и две реальные попытки. Попроси конкретный совет или знакомство, если оно действительно нужно. Следующий выпуск — что попробовали.',
  },
  talking,
]
export const counters = ['Просмотры', 'Лайки', 'Комментарии', 'Сохранения', 'Подписки', 'Обращения']
export type Card = {
  id: string
  rev: number
  title: string
  stage: (typeof stages)[number]
  account: (typeof accounts)[number]
  format: string
  start: string
  plan: string
  caption: string
  url: string
  source: string
  ready: string[]
  metrics: (number | null)[]
  note: string
}
export function draft(i = 0): Card {
  const format = formats[i]
  return {
    id: '',
    rev: 0,
    title: '',
    stage: 'Идея',
    account: 'Личный',
    format: format.title,
    start: format.start,
    plan: format.plan,
    caption: '',
    url: '',
    source: '',
    ready: [],
    metrics: counters.map(() => null),
    note: '',
  }
}
export function safeLink(raw: string): string {
  try {
    const u = new URL(raw)
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return ''
    if (
      ![
        'instagram.com',
        'www.instagram.com',
        'youtube.com',
        'www.youtube.com',
        'youtu.be',
        'disk.yandex.ru',
        'disk.yandex.com',
        'yadi.sk',
        'mglass.pro',
        'www.mglass.pro',
        'app.mglass.pro',
      ].includes(u.hostname)
    )
      return ''
    return u.href
  } catch {
    return ''
  }
}
export function parseCard(input: unknown): Card | null {
  if (!input || typeof input !== 'object') return null
  const x = input as Card
  if (typeof x.id !== 'string' || (x.id !== '' && !/^[a-z0-9-]{1,60}$/.test(x.id))) return null
  if (!Number.isSafeInteger(x.rev) || x.rev < 0 || (x.id === '') !== (x.rev === 0)) return null
  if (
    !stages.includes(x.stage) ||
    !accounts.includes(x.account) ||
    !formats.some((f) => f.title === x.format)
  )
    return null
  const { title, start, plan, caption, url, source, note } = x
  if (
    ![title, start, plan, caption, url, source, note].every((s) => typeof s === 'string' && s.length <= 6000)
  )
    return null
  if (!title.trim() || title.length > 150 || (url && !safeLink(url)) || (source && !safeLink(source)))
    return null
  if (!Array.isArray(x.ready) || x.ready.length > shots.length || !x.ready.every((s) => shots.includes(s)))
    return null
  if (
    !Array.isArray(x.metrics) ||
    x.metrics.length !== counters.length ||
    !x.metrics.every((m) => m === null || (Number.isSafeInteger(m) && m >= 0))
  )
    return null
  return {
    id: x.id,
    rev: x.rev,
    title: title.trim(),
    start,
    plan,
    caption,
    url,
    source,
    note,
    format: x.format,
    stage: x.stage,
    account: x.account,
    ready: [...new Set(x.ready)],
    metrics: x.metrics,
  }
}
export function crew(ready: string[]) {
  const todo = [
    'Общий план до начала, запомните точку.',
    'Замер крупно, если вы на замере.',
    '',
    'Один короткий фрагмент работы со стороны.',
    'После — тот же общий план и деталь в движении.',
  ]
    .filter((_, i) => !ready.includes(shots[i]))
    .filter(Boolean)
  return todo.length
    ? [
        'Ребята, если на объекте разрешили съёмку, снимите, пожалуйста, вертикально по 5 секунд.',
        ...todo,
        'Без лиц, адресов, документов и отражений людей. Снимаем только со свободных рук, когда это безопасно. Спасибо!',
      ].join('\n')
    : ''
}

export function speech(card: Pick<Card, 'start' | 'plan'>) {
  return [card.start.trim(), card.plan.trim()].filter(Boolean).join('\n\n')
}
