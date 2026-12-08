// Разбор docs/avito-b2b/LISTINGS.md в карточки объявлений GLASMEN.
//
// Тексты объявлений живут в одном месте — в LISTINGS.md. Фид автозагрузки, страница для
// владельца (scripts/avito-b2b/page.py) и кабинет читают один и тот же источник: вторая копия
// текстов неизбежно разошлась бы с первой, как уже было со списками протокола старта.
//
// Чистая функция без обращений к диску: файл читает тот, кто вызывает. Так её можно покрыть
// тестами на выдуманной разметке и не тащить fs в маршрут Next.

export type ListingCard = {
  /** Номер из сетки LISTINGS.md. Постоянный идентификатор объявления, не порядок. */
  num: string
  /** Рубрика Авито из сетки, как её написал владелец: «Мебель и интерьер → Зеркала». */
  rubric: string
  title: string
  /** Цена в поле объявления, рублями. null — если в сетке «от …» без числа не распознано. */
  price: number | null
  /** Текст объявления: тело из LISTINGS.md плюс общий хвост. */
  description: string
}

/**
 * Склейка переносов. В markdown строки перенесены для чтения, в объявлении абзац — одна
 * строка. Правило то же, что в page.py: строка продолжает предыдущую, если начинается со
 * строчной буквы или скобки.
 */
export function unwrap(block: string): string {
  const out: string[] = []
  for (const line of block.split('\n')) {
    const prev = out.length ? out[out.length - 1] : null
    const first = line.charAt(0)
    const continues = prev && line && (first === '(' || (first.toLowerCase() === first && first.toUpperCase() !== first))
    if (continues) out[out.length - 1] = prev + ' ' + line
    else out.push(line)
  }
  return out.join('\n').trim()
}

/** Цена из ячейки сетки: «1 500 ₽», «от 630 ₽» → 1500, 630. Пробелы внутри числа — неразрывные. */
export function parsePrice(cell: string): number | null {
  const digits = cell.replace(/[\s  ]/g, '').match(/(\d+)/)
  return digits ? Number(digits[1]) : null
}

export function parseListings(md: string): ListingCard[] {
  const tailBlock = /## Общий хвост описания[\s\S]*?```\n([\s\S]*?)```/.exec(md)
  if (!tailBlock) throw new Error('LISTINGS.md: не найден «Общий хвост описания»')
  const tail = unwrap(tailBlock[1])

  const rows = [...md.matchAll(/^\| (\d{1,2}) \| ([^|]+)\| ([^|]+)\| ([^|]+)\|$/gm)]
  if (!rows.length) throw new Error('LISTINGS.md: не найдена сетка объявлений')

  // Текст объявления — первый блок кода в его разделе. У некоторых объявлений между
  // заголовком и текстом стоит абзац про категорию, поэтому до блока пропускаем что угодно,
  // но не выходим за пределы раздела: следующий «### » принадлежит уже другому объявлению.
  const bodies = new Map<string, string>()
  for (const m of md.matchAll(/^### (\d{1,2})\. (?:(?!^### )[\s\S])*?```\n([\s\S]*?)```/gm)) {
    if (!bodies.has(m[1])) bodies.set(m[1], m[2])
  }

  const cards: ListingCard[] = []
  for (const [, num, rubric, title, price] of rows) {
    const body = bodies.get(num)
    // Строка сетки без текста — это рассинхрон разметки, а не объявление без описания:
    // молча пропустить значило бы выложить в фид неполный набор и не заметить.
    if (!body) throw new Error(`LISTINGS.md: у объявления №${num} нет текста`)
    cards.push({
      num,
      rubric: rubric.trim(),
      title: title.trim(),
      price: parsePrice(price),
      description: unwrap(body) + '\n\n' + tail,
    })
  }
  return cards
}
