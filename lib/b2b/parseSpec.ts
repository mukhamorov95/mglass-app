import { emptyLine, said, type QuoteSpec, type SpecLine, type EdgeKind } from './quoteSpec'

// Разбор переписки в ТЗ (этап С2, docs/b2b/SALES_AGENTS_ROUTE.md).
//
// Кодом, не моделью. Не из недоверия к модели, а потому что разбор обязан быть
// воспроизводимым: менеджер правит смету, и он должен понимать, откуда взялась каждая
// цифра. Модель подключается на этапе С5 — там, где надо понять намерение, а не число.
//
// Правило файла: ничего не додумывать. Не нашлось — `null`, а не ноль и не «обычное».
// Умолчания подставляются в одном месте — `withDefaults` в quoteSpec.ts, — и помечаются
// как подставленные.

const RU = '[а-яё]'
const NOT_LETTER = '(?![a-zа-яё])'
const num = (s: string) => Number(s.replace(',', '.'))

// Размер: 1425×530, 142.5 на 53, 768х150мм, 2750*1605. Русская «х» и латинская «x»
// встречаются обе; сантиметры клиенты пишут без единиц.
const SIZE_RE = /(\d{2,5}(?:[.,]\d+)?)\s*(?:[xх×*]|\sна\s)\s*(\d{2,5}(?:[.,]\d+)?)\s*(мм|см|м)?/gi
// Диаметр: «10 зеркал диаметром 139мм», «Ø600». Оба знака диаметра ходят вместе —
// Ø (U+00D8) и ∅ (U+2205); счёт по одному из них занижает находки.
const DIAM_RE = /(?:диаметр[а-яё]*\s*|[Ø∅]\s*)(\d{2,4}(?:[.,]\d+)?)\s*(мм|см)?/gi
// Толщина: «толщина 4 мм», «стекло 8мм», «толщиной 1,5 см».
const THICK_RE = /толщин[а-яё]*\s*(?:стекла\s*)?(\d{1,2}(?:[.,]\d)?)\s*(мм|см)?|(\d{1,2}(?:[.,]\d)?)\s*мм(?![a-zа-яё])/gi
// «10 зеркал», «12 стекол», «9 деталей» — число перед изделием во множественном числе.
// Без этого «12 стекол размером 500х500» читалось как одна штука.
// «стекло» в единственном числе тоже считается: «Одно стекло 1176×476» в перечне.
// «стекол» и «стёкол» отдельно: в них между «к» и «л» стоит беглая гласная, под
// шаблон `стекл…` они не подходят.
const THINGS = `(?:зеркал${RU}*|стекл${RU}*|стекол|стёкол|полок|полки|детал${RU}+|двер${RU}+|панел${RU}+|листов?|заготовок|экземпляр${RU}*|прямоугольник${RU}*)`
const QTY_RE = new RegExp(`(\\d{1,5})\\s*(?:штук${RU}*|шт${NOT_LETTER}|${THINGS})`, 'gi')
// Словом тоже считают: «Одно стекло 1176×476» в перечислении. Без этого позиция
// забирала количество у соседней строки списка.
const WORD_NUM: Record<string, number> = {
  'одно': 1, 'один': 1, 'одна': 1, 'одного': 1,
  'два': 2, 'две': 2, 'двух': 2, 'три': 3, 'трёх': 3, 'трех': 3,
  'четыре': 4, 'пять': 5, 'шесть': 6, 'семь': 7, 'восемь': 8, 'девять': 9, 'десять': 10,
}
// `\b` здесь не годится: в JS границей слова считаются только ASCII-буквы, и перед
// «Одно» он не срабатывает вовсе (та же ловушка описана в lib/b2b/inquiryTriage.ts).
const WORD_QTY_RE = new RegExp(`(?<![а-яёa-z])(${Object.keys(WORD_NUM).join('|')})\\s+(?:штук${RU}*|${THINGS})`, 'gi')

const EDGE_WORDS: { re: RegExp; kind: EdgeKind }[] = [
  { re: /полиров[а-яё]*|еврокромк[а-яё]*/i, kind: 'polished' },
  { re: /шлифов[а-яё]*/i, kind: 'ground' },
  { re: /матов[а-яё]*\s+кромк[а-яё]*/i, kind: 'matte' },
  { re: /без\s+обработк[а-яё]*|кромк[а-яё]*\s+не\s+нужн[а-яё]*/i, kind: 'none' },
]

// Материал словами клиента. Порядок важен: «матовое белое осветлённое» должно остаться
// матовым, а не стать осветлённым, поэтому более частные признаки идут раньше.
const MATERIALS: { re: RegExp; label: string }[] = [
  { re: /зеркал[а-яё]*\s+тонирован[а-яё]*|тонирован[а-яё]*\s+зеркал[а-яё]*/i, label: 'зеркало тонированное' },
  { re: /зеркал[а-яё]*/i, label: 'зеркало' },
  { re: /триплекс[а-яё]*/i, label: 'триплекс' },
  { re: /матов[а-яё]*|сатин[а-яё]*/i, label: 'матовое' },
  { re: /осветл[а-яё]*|optiwhite|crystalvision/i, label: 'осветлённое' },
  { re: /бронз[а-яё]*/i, label: 'бронза' },
  { re: /тонирован[а-яё]*|graphit|серо[а-яё]*/i, label: 'тонированное' },
  { re: /прозрачн[а-яё]*|обычн[а-яё]*\s+стекл[а-яё]*|стекл[а-яё]*/i, label: 'прозрачное' },
]

const TEMPERED_RE = /закал[её]нн[а-яё]*|кал[её]н[а-яё]*|закалк[а-яё]*/i
const FACET_RE = /фацет[а-яё]*/i
// «фаска» клиенты пишут и про фацет, и про притупление кромки — сам не решаю.
const HOLES_RE = /(\d{1,4})?\s*отверсти[а-яё]*|сверл[а-яё]*/i

/** В миллиметры. Дробная часть без единиц выдаёт сантиметры: «142.5 на 53». */
function toMm(raw: string, unit?: string): number {
  const v = num(raw)
  if (unit === 'см') return Math.round(v * 10)
  if (unit === 'мм') return Math.round(v)
  return Math.round(raw.includes('.') || raw.includes(',') ? v * 10 : v)
}

function firstMatch<T>(src: string, table: { re: RegExp; label?: string; kind?: T }[]) {
  for (const row of table) if (row.re.test(src)) return row
  return null
}

/** Толщина, названная во всей заявке: обычно она одна на весь заказ. */
function globalThickness(src: string): number | null {
  const found: number[] = []
  for (const m of src.matchAll(THICK_RE)) {
    const raw = m[1] ?? m[3]
    if (!raw) continue
    const unit = m[2] ?? 'мм'
    // Толщину не округляем: 1,5 мм — настоящее зеркало, а Math.round сделал бы из
    // него 2 мм и посчитал бы по чужой цене.
    const mm = unit === 'см' ? num(raw) * 10 : num(raw)
    // Толщина стекла — от 1 до 25 мм. Всё, что крупнее, это размер, а не толщина.
    if (mm >= 1 && mm <= 25) found.push(mm)
  }
  if (!found.length) return null
  // Разные толщины в одной заявке — не наше дело выбирать: берём первую названную,
  // а менеджер увидит в разборе, что их было несколько.
  return found[0]
}

/**
 * Количество рядом с позицией. Сначала ближайшее СЛЕВА («Полки (9шт) 768х150»), и
 * только если слева ничего нет — справа: «20,5х26,5см 6штук» тоже живой порядок слов.
 */
function qtyNear(src: string, at: number): number | null {
  let left: { pos: number; n: number } | null = null
  let right: { pos: number; n: number } | null = null
  const hits = [
    ...[...src.matchAll(QTY_RE)].map(m => ({ pos: m.index ?? 0, n: Number(m[1]) })),
    ...[...src.matchAll(WORD_QTY_RE)].map(m => ({ pos: m.index ?? 0, n: WORD_NUM[m[1].toLowerCase()] })),
  ].sort((a, b) => a.pos - b.pos)
  for (const { pos, n } of hits) {
    if (pos <= at) { if (!left || pos > left.pos) left = { pos, n } }
    else if (!right) right = { pos, n }
  }
  // Больше 120 символов до размера — это уже про другую позицию.
  if (left && at - left.pos <= 120) return left.n
  if (right && right.pos - at <= 40) return right.n
  return null
}

export type ParseReport = {
  spec: QuoteSpec
  /** Сколько толщин встретилось: больше одной — менеджеру надо посмотреть самому. */
  thicknessCount: number
  /** Текст не содержит ни размера, ни диаметра — разбирать нечего. */
  nothingToParse: boolean
  /**
   * Почему разбору нельзя верить на слово. Непустой список значит «считать нельзя»,
   * даже когда все поля заполнены: уверенная ошибка дороже честного «не понял».
   */
  doubts: string[]
}

// Обороты, после которых разобранные числа перестают быть заказом: диапазон вместо
// размера, прикидка вместо размера, чертёж вместо перечисления.
const DOUBT_RULES: { re: RegExp; why: string }[] = [
  // Снова без `\b`: перед «от» и после «до» стоят кириллические буквы, а JS их
  // границей слова не считает.
  { re: /(?<![а-яёa-z])от\s+\d[\d.,]*\s*[xх×*]\s*\d[\d.,]*\s*до(?![а-яё])/i, why: 'размеры названы диапазоном «от и до»' },
  { re: /примерн[а-яё]*|около|приблизит[а-яё]*|ориентировочн[а-яё]*/i, why: 'размер назван примерно' },
  { re: /\bdxf\b|чертеж[а-яё]*|чертёж[а-яё]*|эскиз[а-яё]*|по\s+образц[а-яё]*/i, why: 'состав в чертеже или по образцу' },
  { re: /сложн[а-яё]*\s+контур[а-яё]*|фигурн[а-яё]*\s+рез[а-яё]*|скругл[а-яё]*/i, why: 'деталь не прямоугольная' },
]

export function parseSpec(text: string, inquiryId: number | null = null): ParseReport {
  const src = (text ?? '').slice(0, 4000)
  const lines: SpecLine[] = []

  const thickness = globalThickness(src)
  let thicknessCount = 0
  for (const m of src.matchAll(THICK_RE)) {
    const raw = m[1] ?? m[3]
    if (raw && (m[2] === 'см' ? num(raw) * 10 : num(raw)) <= 25) thicknessCount++
  }

  // Побеждает тот материал, который клиент назвал ПЕРВЫМ, а не тот, что выше в
  // списке. «осветлённое … если делаете тонкий триплекс вместо закалки» — это просьба
  // про осветлённое, триплекс там назван как запасной вариант.
  const material = MATERIALS
    .map(row => ({ row, at: src.search(row.re) }))
    .filter(x => x.at >= 0)
    .sort((a, b) => a.at - b.at)[0]?.row ?? null
  const edge = EDGE_WORDS.find(e => e.re.test(src)) ?? null
  const tempered = TEMPERED_RE.test(src)
  const facet = FACET_RE.test(src)
  const holesM = src.match(HOLES_RE)

  const add = (w: number, h: number, at: number) => {
    const n = lines.length + 1
    const qty = qtyNear(src, at)
    lines.push({
      ...emptyLine(n),
      material: material ? said(material.label) : null,
      thicknessMm: thickness != null ? said(thickness) : null,
      widthMm: said(w), heightMm: said(h),
      quantity: qty != null ? said(qty) : null,
      edge: edge ? said(edge.kind) : null,
      tempered: tempered ? said(true) : null,
      facet: facet ? said(true) : null,
      holes: holesM ? said(holesM[1] ? Number(holesM[1]) : 1) : null,
      quote: (src.slice(0, at).split(/[;\n]/).pop() ?? '') + src.slice(at).split(/[;\n]/)[0],
    })
  }

  for (const m of src.matchAll(SIZE_RE)) {
    // Масштаб у пары общий, и названная единица важнее догадки по дробной части:
    // «239,4 × 149,4 мм» — это миллиметры, а не сантиметры. Без единицы дробь выдаёт
    // сантиметры: «138.5 на 47». Переводить числа порознь значит получить 1385×47.
    const unit = m[3]
    const k = unit === 'см' ? 10 : unit === 'м' ? 1000 : unit === 'мм' ? 1
      : (/[.,]/.test(m[1]) || /[.,]/.test(m[2])) ? 10 : 1
    const side = (raw: string) => Math.round(num(raw) * k)
    add(side(m[1]), side(m[2]), m.index ?? 0)
  }
  // Круглая деталь: диаметр в обе стороны — калькулятор считает по габариту. Но
  // «8 отверстий Ø15 мм» — это отверстия в детали, а не восемь круглых деталей:
  // диаметр после слова «отверстие» позицией не становится.
  for (const m of src.matchAll(DIAM_RE)) {
    const at = m.index ?? 0
    if (/отверсти[а-яё]*|сверл[а-яё]*/i.test(src.slice(Math.max(0, at - 40), at))) continue
    const d = toMm(m[1], m[2])
    add(d, d, at)
  }

  // Размеров нет, но материал и толщина названы — одна позиция без габарита: так
  // менеджер увидит, что спросить осталось только размер.
  if (!lines.length && (material || thickness != null)) {
    lines.push({
      ...emptyLine(1),
      material: material ? said(material.label) : null,
      thicknessMm: thickness != null ? said(thickness) : null,
      edge: edge ? said(edge.kind) : null,
      tempered: tempered ? said(true) : null,
      facet: facet ? said(true) : null,
      quote: src.slice(0, 80).trim() || null,
    })
  }

  const doubts = DOUBT_RULES.filter(r => r.re.test(src)).map(r => r.why)
  if (thicknessCount > 1) doubts.push(`толщин названо ${thicknessCount}`)
  for (const line of lines) {
    if (lines.length === 1) line.quote = src
    const articles = new Set(Array.from((line.quote ?? '').matchAll(
      /(?:артикул|арт\.|материал(?=\s*[№#]))\s*[:№#-]?\s*(\d+)(?![\p{L}\d-])/giu,
    ), match => Number(match[1])))
    if (articles.size === 1) {
      line.materialId = [...articles][0]
      line.material ??= said(`Артикул №${line.materialId}`)
    }
    if (articles.size > 1) doubts.push(`позиция ${line.n}: указано несколько артикулов`)
  }

  return {
    spec: { inquiryId, lines, delivery: null, comment: null },
    thicknessCount,
    nothingToParse: lines.length === 0,
    doubts,
  }
}
