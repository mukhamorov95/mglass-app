import { parseSpec } from './parseSpec'
import { type FlagKey, type LeadFlags } from '@/lib/avito/flags'

// Иван B2B: что уже ясно по заказу стекла или зеркала, а что спросить (решение
// владельца 07.12.2026, профиль продажника).
//
// Принцип владельца: сначала разобрать всё, что прислал клиент, и спрашивать только
// непонятное — по одному, без списков. О чём клиент не писал и что к заказу не
// относится, не спрашиваем: не упомянул фацет — про фацет молчим.
//
// Порядок параметров — порядок владельца: стекло или зеркало → толщина → материал →
// кромка → закалка → отверстия и вырезы → криволинейка → фацет.
//
// Что видно в тексте, находит код (parseSpec + слова отказа ниже), воспроизводимо.
// Ответы в диалоге («нет», «да, на всех») снимает модель теми же флагами.

export const SPEC_KEYS = [
  'spec_kind', 'spec_thickness', 'spec_material', 'spec_edge',
  'spec_tempering', 'spec_holes', 'spec_curves', 'spec_facet',
] as const satisfies readonly FlagKey[]
export type SpecKey = typeof SPEC_KEYS[number]

const RU = '(?<![а-яёa-z])'
const MIRROR_RE = /зеркал[а-яё]*/i
const GLASS_RE = /стекл[а-яё]*|стекол|стёкол|триплекс/i
// Материал назван словами, а не просто «стекло»: parseSpec любое «стекло» читает как
// прозрачное, а владельцу нужно знать, осветлённое оно, обычное или тонированное.
const MATERIAL_SAID_RE = /прозрачн[а-яё]*|обычн[а-яё]*|осветл[а-яё]*|неосветл[а-яё]*|optiwhite|crystalvision|тонир[а-яё]*|бронз[а-яё]*|графит[а-яё]*|graphit|сер[ыо][а-яё]*|матов[а-яё]*|сатин[а-яё]*|триплекс/i
const NO_TEMPER_RE = new RegExp(`без\\s+закалк|${RU}не\\s+(?:нужн[а-яё]*\\s+)?закал|незакал[её]нн|сыро[её]\\s+стекл|обычн[а-яё]*\\s+сыр`, 'i')
const NO_HOLES_RE = /без\s+(?:отверсти|сверл|вырез)|отверсти[а-яё]*\s+не\s+нужн|отверсти[а-яё]*\s+нет/i
const CUTOUT_RE = /вырез[а-яё]*|паз[а-яё]*|под\s+розетк/i
const CURVE_RE = /скругл[а-яё]*|радиус[а-яё]*|фигурн[а-яё]*|криволин[а-яё]*|овал[а-яё]*|кругл[а-яё]*|диаметр[а-яё]*|[Ø∅]|арк[аио]/i
const NO_CURVE_RE = /прямоугольн[а-яё]*|углы\s+прям[а-яё]*|без\s+скруглен/i
const FACET_ALL_RE = /фацет[а-яё]*\s+(?:на\s+)?(?:всех|все|везде)|(?:на\s+)?(?:всех|все)\s+(?:детал[а-яё]*\s+)?(?:с\s+)?фацет/i
const FACET_RE = /фацет[а-яё]*/i

export type SpecRead = {
  /** Флаги «параметр ясен», найденные в тексте клиента. */
  flags: Partial<Record<SpecKey, true>>
  kind: 'mirror' | 'glass' | null
  /** Что уже понятно, словами — для брифинга Ивану и карточки менеджеру. */
  known: string[]
}

/** Разбор всего, что написал клиент (все его сообщения подряд). */
export function readSpecFromText(clientText: string): SpecRead {
  const src = (clientText ?? '').slice(0, 6000)
  const rep = parseSpec(src)
  const line = rep.spec.lines[0] ?? null
  const flags: SpecRead['flags'] = {}
  const known: string[] = []

  const mirrorAt = src.search(MIRROR_RE)
  const glassAt = src.search(GLASS_RE)
  const kind = mirrorAt < 0 && glassAt < 0 ? null
    : glassAt < 0 || (mirrorAt >= 0 && mirrorAt < glassAt) ? 'mirror' : 'glass'
  if (kind) { flags.spec_kind = true; known.push(kind === 'mirror' ? 'зеркало' : 'стекло') }

  if (line?.thicknessMm) { flags.spec_thickness = true; known.push(`толщина ${line.thicknessMm.value} мм`) }

  // Зеркало: материал и закалку владелец не спрашивает — у зеркала их нет в этом смысле.
  if (kind === 'mirror') { flags.spec_material = true; flags.spec_tempering = true }
  else if (MATERIAL_SAID_RE.test(src) && line?.material) { flags.spec_material = true; known.push(`материал: ${line.material.value}`) }

  if (line?.edge) { flags.spec_edge = true; known.push(`кромка: ${line.edge.value === 'polished' ? 'полировка' : line.edge.value === 'ground' ? 'шлифовка' : line.edge.value === 'none' ? 'без обработки' : 'матовая'}`) }

  if (kind === 'glass') {
    if (line?.tempered || NO_TEMPER_RE.test(src)) {
      flags.spec_tempering = true
      known.push(NO_TEMPER_RE.test(src) ? 'без закалки' : 'закалка')
    }
  }

  if (line?.holes || CUTOUT_RE.test(src) || NO_HOLES_RE.test(src)) {
    flags.spec_holes = true
    known.push(NO_HOLES_RE.test(src) ? 'без отверстий' : 'есть отверстия или вырезы')
  }

  if (CURVE_RE.test(src) || NO_CURVE_RE.test(src)) {
    flags.spec_curves = true
    known.push(NO_CURVE_RE.test(src) && !CURVE_RE.test(src) ? 'детали прямоугольные' : 'есть криволинейные детали')
  }

  // Фацет: не упомянут — вопроса нет. Упомянут при одной детали или «на всех» — ясно.
  // Упомянут при нескольких деталях — надо понять, на всех или на части.
  const pieces = rep.spec.lines.reduce((s, l) => s + (l.quantity?.value ?? 1), 0)
  if (!FACET_RE.test(src) || pieces <= 1 || FACET_ALL_RE.test(src)) flags.spec_facet = true
  if (FACET_RE.test(src)) known.push(FACET_ALL_RE.test(src) ? 'фацет на всех деталях' : 'фацет')

  return { flags, kind, known }
}

const ASK: Record<SpecKey, string> = {
  spec_kind: 'стекло или зеркало',
  spec_thickness: 'какая толщина',
  spec_material: 'какое стекло: обычное, осветлённое или тонированное',
  spec_edge: 'нужна ли обработка кромки, и если да — полировка или шлифовка',
  spec_tempering: 'нужна ли закалка',
  spec_holes: 'есть ли отверстия или вырезы',
  spec_curves: 'есть ли скруглённые углы или фигурные детали',
  spec_facet: 'фацет на всех деталях или только на некоторых (на каких)',
}

/** Следующий вопрос Ивана B2B по порядку владельца. null — по заказу всё ясно. */
export function nextSpecQuestion(flags: LeadFlags): { key: SpecKey; ask: string } | null {
  const key = SPEC_KEYS.find(k => !flags[k])
  return key ? { key, ask: ASK[key] } : null
}

export const specComplete = (flags: LeadFlags): boolean => SPEC_KEYS.every(k => !!flags[k])
