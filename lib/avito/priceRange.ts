import type { CalcOptions, CalcType, QuickCalcResult } from '@/lib/quickCalc'

// Вилка цены для Ивана. Решение владельца 08.12.2026: Иван называет цену вилкой
// по калькулятору. Нижняя граница — неосветлённое стекло и бюджетная фурнитура,
// верхняя — осветлённое стекло и стандартная (премиальная) фурнитура в цвете
// клиента. Даже если клиент просит осветлённое, нижнюю считаем по обычному стеклу.
// Цену считает код, Иван её только озвучивает: guardPrices вырежет любую другую сумму.

export type PriceRange = {
  product: 'shower' | 'mirror'
  low: number
  high: number
  withMounting: boolean
  lowLabel: string
  highLabel: string
}

export type Calc = (type: CalcType, width: number, height: number, options?: CalcOptions) => Promise<QuickCalcResult | null>

// «90х190», «900 на 1900», «90*190 см», «1200 x 2000 мм».
const SIZE_RE = /(\d{2,4}(?:[.,]\d)?)\s*(?:см|мм|cm|mm)?\s*(?:[xхXХ×*]|на)\s*(\d{2,4}(?:[.,]\d)?)\s*(?:см|мм|cm|mm)?/

export function parseSizes(text: string): { width: number; height: number } | null {
  const m = text.match(SIZE_RE)
  if (!m) return null
  const a = Number(m[1].replace(',', '.'))
  const b = Number(m[2].replace(',', '.'))
  if (!(a > 0 && b > 0)) return null
  return { width: a, height: b }
}

export function detectProduct(text: string): 'shower' | 'mirror' | null {
  const t = text.toLowerCase()
  if (/душев|шторк|перегородк[аиуе]? (?:в|для) (?:душ|ванн)/.test(t)) return 'shower'
  if (/зеркал/.test(t)) return 'mirror'
  return null
}

const COLOR_RE: [RegExp, string][] = [
  [/ч[её]рн|black/i, 'black'], [/бронз/i, 'bronze'], [/золот|gold/i, 'gold'], [/бел(?:ый|ая|ое|ую)/i, 'white'],
]

export function detectColor(text: string): string {
  for (const [re, v] of COLOR_RE) if (re.test(text)) return v
  return 'chrome'
}

const roundDown = (n: number) => Math.floor(n / 500) * 500
const roundUp = (n: number) => Math.ceil(n / 500) * 500

export async function priceRange(clientText: string, known: { product?: string | null; sizes?: string | null }, calc: Calc): Promise<PriceRange | null> {
  const all = [known.product ?? '', known.sizes ?? '', clientText].join('\n')
  const product = detectProduct(all)
  const sizes = parseSizes(known.sizes ?? '') ?? parseSizes(clientText)
  if (!product || !sizes) return null

  if (product === 'shower') {
    const corner = /углов/i.test(all)
    const model = corner ? 'M6' : 'M2'
    const color = detectColor(all)
    // Бюджетный класс есть не во всех цветах — берём цвет клиента, если он там есть.
    const lowColor = ['chrome', 'black', 'white'].includes(color) ? color : 'chrome'
    const [lo, hi] = await Promise.all([
      calc('shower', sizes.width, sizes.height, { model, tier: 'budget', hardwareColor: lowColor, glassType: 'М1 прозрачное', withMounting: true }),
      calc('shower', sizes.width, sizes.height, { model, tier: 'standard', hardwareColor: color, glassType: 'Осветлённое CrystalVision', withMounting: true }),
    ])
    if (!lo || !hi) return null
    return build('shower', lo.finalPrice, hi.finalPrice, 'обычное стекло, бюджетная фурнитура', 'осветлённое стекло, фурнитура стандарт')
  }

  const hasLighting = /подсвет/i.test(all)
  const [lo, hi] = await Promise.all([
    calc('mirror', sizes.width, sizes.height, { mirrorType: 'silver', hasLighting, withMounting: true }),
    calc('mirror', sizes.width, sizes.height, { mirrorType: 'crystal_vision', hasLighting, withMounting: true }),
  ])
  if (!lo || !hi) return null
  return build('mirror', lo.finalPrice, hi.finalPrice, 'обычное зеркало', 'осветлённое зеркало')
}

function build(product: PriceRange['product'], a: number, b: number, lowLabel: string, highLabel: string): PriceRange | null {
  if (!(a > 0 && b > 0)) return null
  const low = roundDown(Math.min(a, b))
  const high = roundUp(Math.max(a, b))
  return { product, low, high, withMounting: true, lowLabel, highLabel }
}

const rub = (n: number) => n.toLocaleString('ru-RU').replace(/ /g, ' ')

export function priceRangeBrief(r: PriceRange): string {
  return `- Вилка цены (посчитал калькулятор, с монтажом, без доставки): от ${rub(r.low)} ₽ (${r.lowLabel}) до ${rub(r.high)} ₽ (${r.highLabel}). ` +
    'Если клиент спросил цену — назови ровно эти две суммы и скажи, что точная цена после замера. Других сумм не называй.'
}

// Вилка по истории диалога: только частный клиент, сбой расчёта = без вилки.
export async function priceRangeForDialog(
  history: { from: 'client' | 'manager'; text: string }[],
  known: { product?: string | null; sizes?: string | null },
  b2b: boolean,
  calc: Calc,
): Promise<PriceRange | null> {
  if (b2b) return null
  const clientText = history.filter(m => m.from === 'client').map(m => m.text).join('\n')
  try { return await priceRange(clientText, known, calc) } catch { return null }
}
