import { calcItem, effectiveItemTotal, type B2BRates, type B2BOrderItem } from '@/lib/b2bCalculator'
import { discountForMaterial } from './clientPrices'
import type { B2BMaterial } from '@/lib/types'
import {
  impossibleReasons, lineGaps, specGaps, withDefaults,
  type Impossible, type QuoteLine, type QuoteResult, type QuoteSpec, type SpecLine,
} from './quoteSpec'

// Сметчик (этап С3, docs/b2b/SALES_AGENTS_ROUTE.md): ТЗ → смета.
//
// Считает тот же `calcItem`, что и калькулятор менеджера, теми же справочниками. Это
// не «похожий расчёт», а буквально одна функция: иначе цена в чате и цена на экране
// разошлись бы, и доверять нельзя было бы ни одной.
//
// Модели здесь нет и быть не может. Её дело — разбор (lib/b2b/parseSpec.ts), а цену
// называет только код.

export type QuoterDeps = {
  materials: B2BMaterial[]
  rates: B2BRates
  /** Скидка клиента. Новому с Авито — ноль; партнёрская ставится отдельно. */
  onItem?: (item: B2BOrderItem) => void
  discountPercent?: number
}

/** Как слова клиента ложатся на справочник: категория и предпочтительное имя. */
const MATERIAL_MAP: Record<string, { category: string; prefer?: RegExp }> = {
  'прозрачное': { category: 'стекло', prefer: /прозрачн/i },
  'осветлённое': { category: 'стекло', prefer: /светл|crystalvision|optiwhite|flutelite/i },
  'матовое': { category: 'сатин', prefer: /сатинированное|бесцветн/i },
  'бронза': { category: 'тонированное', prefer: /бронз/i },
  'тонированное': { category: 'тонированное' },
  'зеркало': { category: 'зеркало' },
  'зеркало тонированное': { category: 'зеркало', prefer: /тонирован|бронз/i },
}

export type Pick =
  | { ok: true; material: B2BMaterial }
  | { ok: false; why: string; available: number[]; options?: B2BMaterial[] }

/**
 * Материал справочника по словам клиента и толщине. Толщина обязана совпасть точно:
 * «посчитаем по ближайшей» — это чужая цена под видом ответа.
 */
export function pickMaterial(label: string, thicknessMm: number, materials: B2BMaterial[], source = '', article: number | null = null): Pick {
  const map = MATERIAL_MAP[label]
  if (article != null) {
    const m = materials.find(row => row.id === article && row.active && row.thickness === thicknessMm && (row.sale_price ?? 0) > 0)
    if (!m || (map && m.category !== map.category)) return { ok: false, why: `Проверьте артикул №${article}, материал, толщину и цену`, available: [] }
    return { ok: true, material: m }
  }
  if (!map) return { ok: false, why: `${label} по справочнику не подбирается`, available: [] }

  // Материал без продажной цены считать нельзя: calcItem выдаст 0 ₽, и это уйдёт
  // клиенту сметой на ноль. Калькулятор менеджера такую позицию просто не даёт
  // добавить — здесь то же правило, только словами.
  const inCategory = materials.filter(m => m.active && m.category === map.category && (m.sale_price ?? 0) > 0)
  const available = [...new Set(inCategory.map(m => m.thickness))].sort((a, b) => a - b)
  const byThickness = inCategory.filter(m => m.thickness === thicknessMm)

  if (!byThickness.length) {
    return {
      ok: false,
      why: available.length
        ? `${label} ${thicknessMm} мм не делаем — есть ${available.join(', ')} мм`
        : `${label} в справочнике нет`,
      available,
    }
  }
  const normalize = (value: string) => value.toLowerCase().replace(/ё/g, 'е')
    .replace(/[^\p{L}\d]+/gu, ' ').split(' ').filter(token => token && token !== 'стекло').join(' ')
  const words = ' ' + normalize(source) + ' '
  const named = byThickness.filter(m => words.includes(' ' + normalize(m.name) + ' '))
  const preferred = byThickness.filter(m => map.prefer?.test(m.name))
  const candidates = named.length ? named : map.prefer ? preferred : byThickness
  if (candidates.length === 1) return { ok: true, material: candidates[0] }
  return { ok: false, why: `Уточните артикул: ${label}, ${thicknessMm} мм`, available, options: candidates.length ? candidates : byThickness }
}

/**
 * Отверстия и вырезы с 25.11 считаются отдельными справочниками и в `calcItem` не
 * входят. Сметчик не делает вид, что их нет: такая позиция уходит человеку.
 */
function extraWork(line: SpecLine): string | null {
  if (line.holes?.value) return 'в деталях есть отверстия — их считаем отдельно'
  if (line.cutouts?.value) return 'в деталях есть вырезы — их считаем отдельно'
  return null
}

const lineTitle = (l: SpecLine, m: B2BMaterial): string =>
  `${m.name}, ${m.thickness} мм, ${l.widthMm!.value}×${l.heightMm!.value} мм`

export function quote(spec: QuoteSpec, deps: QuoterDeps, selections: Record<number, number> = {}): QuoteResult {
  const discount = deps.discountPercent ?? 0

  // 1. Невозможное — раньше всего: отказ с причиной, а не вопрос и не цена.
  const refusals: Impossible[] = spec.lines.flatMap(impossibleReasons)
  for (const l of spec.lines) {
    const extra = extraWork(l)
    if (extra) refusals.push({ what: `позиция ${l.n}`, why: extra, instead: 'передаю менеджеру' })
  }
  if (refusals.length) return { kind: 'refused', reasons: refusals }

  // 2. Неполное ТЗ — вопрос без единой цифры цены (решение владельца 06.12).
  const gaps = specGaps(spec)
  if (!spec.lines.length || gaps.length) {
    return {
      kind: 'incomplete',
      gaps,
      questions: gaps.map(g => QUESTION[g]),
    }
  }

  // 3. Материал: сказанное клиентом есть, а у нас такого нет — это отказ, не вопрос.
  const picked: { line: SpecLine; material: B2BMaterial }[] = []
  const notFound: Impossible[] = []
  const choices: { line: number; options: { id: number; name: string }[] }[] = []
  for (const raw of spec.lines) {
    const l = withDefaults(raw)
    const p = pickMaterial(l.material?.value ?? '', l.thicknessMm!.value, deps.materials, l.quote ?? '', l.materialId)
    if (!p.ok && p.options) {
      const confirmed = p.options.find(m => m.id === selections[l.n])
      if (confirmed) picked.push({ line: l, material: confirmed })
      else choices.push({ line: l.n, options: p.options.map(({ id, name }) => ({ id, name })) })
    } else if (!p.ok) notFound.push({ what: `позиция ${l.n}`, why: p.why, instead: null })
    else picked.push({ line: l, material: p.material })
  }
  if (notFound.length) return { kind: 'refused', reasons: notFound }

  if (choices.length) return { kind: 'incomplete', gaps: ['material'], questions: choices.map(c => `Позиция ${c.line}: какой артикул стекла нужен?`), materialChoices: choices }

  // 4. Счёт. Тот же calcItem, что у менеджера на экране.
  const lines: QuoteLine[] = []
  let total = 0
  for (const { line, material } of picked) {
    const item = calcItem(
      material,
      line.widthMm!.value,
      line.heightMm!.value,
      line.quantity!.value,
      material.waste_percent,
      line.tempered?.value ?? false,
      [],                       // услуги подбирает менеджер
      false, null, [],          // фацет не делаем
      false, 2, null, [],       // триплекс — через менеджера
      true,                     // минимальная цена строки применяется
      deps.rates,
    )
    const orderItem = { ...item, localId: `q${line.n}`, clientPriced: !!(material as B2BMaterial & { clientPriced?: boolean }).clientPriced }
    const sum = effectiveItemTotal(orderItem, discountForMaterial(material, discount))
    deps.onItem?.(orderItem)
    // Последняя застава: ноль здесь означает, что справочник подвёл, а не что
    // работа бесплатна. Такую «смету» отправлять нельзя ни клиенту, ни менеджеру
    // как цену — заявка уходит человеку.
    if (!(sum > 0)) {
      return { kind: 'refused', reasons: [{
        what: `позиция ${line.n}`,
        why: 'цена по справочнику не посчиталась',
        instead: 'передаю менеджеру',
      }] }
    }
    total += sum
    lines.push({
      n: line.n,
      materialId: material.id,
      title: lineTitle(line, material),
      quantity: line.quantity!.value,
      total: sum,
      included: included(item, line),
    })
  }

  return {
    kind: 'quote',
    lines,
    total,
    assumptions: assumptions(spec),
    questions: spec.lines.some(l => l.edge == null) ? [QUESTION_EDGE] : [],
  }
}

const QUESTION: Record<string, string> = {
  material: 'Какое стекло нужно — прозрачное, осветлённое, матовое, тонированное или зеркало?',
  thickness: 'Какая толщина нужна?',
  size: 'Какие размеры детали, в миллиметрах?',
  count: 'Сколько штук?',
}

// Кромку спрашиваем всегда (решение владельца 06.12), но вместе со сметой: на цену
// ответ не влияет, она уже внутри цены за м².
const QUESTION_EDGE = 'Какой торец нужен — полированный или шлифованный? На цену не влияет, нужно для производства.'

function included(item: ReturnType<typeof calcItem>, line: SpecLine): string[] {
  const out = ['кромка']
  if (line.tempered?.value) out.push('закалка')
  if (item.minPriceApplied) out.push('минимальная стоимость строки')
  return out
}

function assumptions(spec: QuoteSpec): string[] {
  const out: string[] = []
  for (const raw of spec.lines) {
    const q = withDefaults(raw).quantity
    if (q?.origin === 'default') out.push(`позиция ${raw.n}: посчитано на ${q.value} шт — количество не названо`)
  }
  return out
}

/** Готова ли заявка к просчёту: без пробелов и без невозможного. */
export function canQuote(spec: QuoteSpec): boolean {
  return spec.lines.length > 0
    && spec.lines.every(l => lineGaps(l).length === 0)
    && !spec.lines.some(l => impossibleReasons(l).length || extraWork(l))
}
