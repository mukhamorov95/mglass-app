// Ограничения изготовимости закаляемого стекла.
// Источник — Приложение № 1 к договору с закалочником: «Подготовка изделий из
// стекла к термоупрочнению и закалке» (ГОСТ 30698, Р 33087), получено 29.11.2026.
// Это требования подрядчика, а не наша политика: деталь вне них он не возьмёт
// или вернёт боем, поэтому проверять надо до цены, а не после.
//
// Цен и себестоимости здесь нет — только геометрия, поэтому файл живёт в репозитории.

export type PartGeometry = {
  width: number            // мм, по факту меньшая сторона считается шириной W
  height: number           // мм
  thickness: number        // мм, t
  holes?: { d: number; n: number }[]
  // Данных ниже сегодня в заказе нет. Пока они не заполняются, правила,
  // которые их требуют, возвращают not_checkable, а не pass.
  holeEdgeOffsets?: number[]      // a — от края до кромки отверстия
  holeCornerOffsets?: number[]    // b — от угла
  holeGaps?: number[]             // c — между кромками двух отверстий
  cutouts?: { x: number; y: number; radius?: number; edgeOffsetX?: number; edgeOffsetY?: number }[]
  cutoutCount?: number            // то, что заказ реально хранит: только счётчик
  cornerRadii?: number[]
  edgeTreatment?: string | null
  countersink?: boolean | null
}

export type CheckStatus = 'pass' | 'fail' | 'not_checkable'

export type RuleResult = {
  key: string
  group: string
  label: string
  status: CheckStatus
  detail: string
  // Что именно нужно, чтобы правило стало проверяемым. Заполняется только у not_checkable.
  missing?: string
}

const ALLOWED_EDGE = ['шлифовка', 'полировка', 'еврокромка']

// t = 7 мм в документе пропущено, выше 19 мм не описано вовсе. Деталь в разрыве
// не получает вердикт автоматом — она уходит человеку.
export function thicknessCovered(t: number): boolean {
  return (t >= 3 && t <= 6) || (t >= 8 && t <= 19)
}

function num(xs: number[] | undefined): number[] {
  return (xs ?? []).filter((v) => typeof v === 'number' && Number.isFinite(v) && v > 0)
}

export function checkPart(p: PartGeometry): RuleResult[] {
  const t = p.thickness
  const W = Math.min(p.width, p.height)
  const L = Math.max(p.width, p.height)
  const holes = (p.holes ?? []).filter((h) => h && h.d > 0 && h.n > 0)
  const hasHoles = holes.length > 0
  const out: RuleResult[] = []

  const push = (
    key: string, group: string, label: string,
    status: CheckStatus, detail: string, missing?: string,
  ) => out.push({ key, group, label, status, detail, ...(missing ? { missing } : {}) })

  // --- Отверстия: то, что проверяется уже сегодня ---

  if (!hasHoles) {
    push('hole.none', 'Отверстия', 'Отверстий нет', 'pass', 'отверстий в позиции нет')
  } else {
    const minW = 8 * t
    push('hole.min_width_of_part', 'Отверстия', 'Минимальная ширина детали с отверстием',
      W >= minW ? 'pass' : 'fail',
      `W = ${W} мм, требуется ≥ 8t = ${minW} мм (t = ${t})`)

    const maxD = W / 3
    const dMax = Math.max(...holes.map((h) => h.d))
    push('hole.max_diameter_vs_width', 'Отверстия', 'Диаметр против ширины детали',
      dMax <= maxD ? 'pass' : 'fail',
      `макс. Ø = ${dMax} мм, допустимо ≤ W/3 = ${maxD.toFixed(1)} мм`)

    const dMin = Math.min(...holes.map((h) => h.d))
    if (t >= 3 && t <= 5) {
      push('hole.min_diameter', 'Отверстия', 'Минимальный диаметр отверстия',
        dMin >= 5 ? 'pass' : 'fail', `мин. Ø = ${dMin} мм, требуется ≥ 5 мм при t = ${t}`)
    } else if (t >= 6 && t <= 19) {
      push('hole.min_diameter', 'Отверстия', 'Минимальный диаметр отверстия',
        dMin >= t ? 'pass' : 'fail', `мин. Ø = ${dMin} мм, требуется ≥ t = ${t} мм`)
    } else {
      push('hole.min_diameter', 'Отверстия', 'Минимальный диаметр отверстия',
        'not_checkable', `толщина ${t} мм документом не описана (задано 3–19)`,
        'требование закалочника для этой толщины')
    }

    // --- Отверстия: то, чего в заказе нет ---

    const edges = num(p.holeEdgeOffsets)
    if (edges.length === 0) {
      push('hole.edge_offset', 'Отверстия', 'Отступ от края',
        'not_checkable', 'в позиции не хранится отступ от края до отверстия',
        'a — расстояние от кромки детали до кромки отверстия, мм')
    } else {
      const need = t <= 6 ? 1.5 * t : 2 * t
      const bad = edges.filter((a) => a < need)
      push('hole.edge_offset', 'Отверстия', 'Отступ от края',
        bad.length === 0 ? 'pass' : 'fail',
        `мин. a = ${Math.min(...edges)} мм, требуется ≥ ${need} мм (${t <= 6 ? '1,5t' : '2t'})`)
    }

    const corners = num(p.holeCornerOffsets)
    if (corners.length === 0) {
      push('hole.corner_offset', 'Отверстия', 'Отступ от угла',
        'not_checkable', 'в позиции не хранится отступ от угла',
        'b — расстояние от угла детали до отверстия, мм')
    } else {
      const need = 6 * t
      push('hole.corner_offset', 'Отверстия', 'Отступ от угла',
        Math.min(...corners) >= need ? 'pass' : 'fail',
        `мин. b = ${Math.min(...corners)} мм, требуется ≥ 6t = ${need} мм`)
    }

    const gaps = num(p.holeGaps)
    const totalHoles = holes.reduce((s, h) => s + h.n, 0)
    if (gaps.length === 0 && totalHoles > 1) {
      push('hole.gap_between', 'Отверстия', 'Расстояние между отверстиями',
        'not_checkable', `отверстий ${totalHoles}, расстояние между ними не хранится`,
        'c — расстояние между кромками соседних отверстий, мм')
    } else if (gaps.length > 0) {
      const need = 0.5 * dMax
      push('hole.gap_between', 'Отверстия', 'Расстояние между отверстиями',
        Math.min(...gaps) >= need ? 'pass' : 'fail',
        `мин. c = ${Math.min(...gaps)} мм, требуется ≥ 0,5D = ${need} мм`)
    }

    // Зенковка обязательна по документу, значит это не опция, а операция
    // себестоимости: её время входит в каждую деталь с отверстием.
    push('hole.countersink_required', 'Отверстия', 'Зенковка обязательна',
      p.countersink === true ? 'pass' : p.countersink === false ? 'fail' : 'not_checkable',
      p.countersink == null
        ? 'признак зенковки в позиции не хранится, а документ требует её всегда'
        : p.countersink ? 'зенковка назначена' : 'зенковка не назначена, документ её требует',
      p.countersink == null ? 'признак зенковки у отверстия' : undefined)
  }

  // --- Вырезы ---

  const cuts = (p.cutouts ?? []).filter((c) => c && c.x > 0 && c.y > 0)
  if (cuts.length === 0 && (p.cutoutCount ?? 0) > 0) {
    push('cutout.geometry', 'Вырезы', 'Геометрия вырезов',
      'not_checkable', `вырезов ${p.cutoutCount}, но хранится только количество`,
      'размер x × y, радиус скругления и отступы от краёв для каждого выреза')
  } else if (cuts.length > 0) {
    const badR = cuts.filter((c) => (c.radius ?? -1) < t)
    push('cutout.corner_radius', 'Вырезы', 'Радиус в углах выреза',
      cuts.every((c) => c.radius != null) ? (badR.length === 0 ? 'pass' : 'fail') : 'not_checkable',
      `требуется R ≥ t = ${t} мм`,
      cuts.every((c) => c.radius != null) ? undefined : 'радиус скругления выреза')

    const badSize = cuts.filter((c) => !(c.x <= L / 3 && c.y <= W / 3))
    push('cutout.max_size', 'Вырезы', 'Размер выреза против детали',
      badSize.length === 0 ? 'pass' : 'fail',
      `допустимо x ≤ ${(L / 3).toFixed(0)} и y ≤ ${(W / 3).toFixed(0)} мм`)

    const haveOffsets = cuts.every((c) => c.edgeOffsetX != null && c.edgeOffsetY != null)
    const badOff = cuts.filter((c) => !((c.edgeOffsetX ?? 0) >= 0.5 * c.x && (c.edgeOffsetY ?? 0) >= 0.5 * c.y))
    push('cutout.edge_offset', 'Вырезы', 'Отступ выреза от края',
      haveOffsets ? (badOff.length === 0 ? 'pass' : 'fail') : 'not_checkable',
      'требуется b ≥ 0,5x и a ≥ 0,5y',
      haveOffsets ? undefined : 'отступы выреза от краёв детали')
  }

  // --- Углы и кромка ---

  const radii = num(p.cornerRadii)
  if (radii.length === 0) {
    push('corner.radius', 'Углы', 'Скругление углов',
      'not_checkable', 'радиусы углов детали не хранятся',
      'радиус каждого угла (прямой ≥ 2 мм, острый ≥ t)')
  } else {
    push('corner.radius', 'Углы', 'Скругление углов',
      Math.min(...radii) >= 2 ? 'pass' : 'fail',
      `мин. R = ${Math.min(...radii)} мм, прямой угол требует ≥ 2 мм`)
  }

  // Кромка без обработки у закаляемой детали невозможна — значит обработка
  // входит в себестоимость всегда, а не как доп-услуга по выбору.
  const edge = (p.edgeTreatment ?? '').trim().toLowerCase()
  push('edge.min_treatment', 'Кромка', 'Минимальная обработка кромки',
    edge === '' ? 'not_checkable'
      : ALLOWED_EDGE.some((a) => edge.includes(a)) ? 'pass' : 'fail',
    edge === '' ? 'обработка кромки в позиции не указана'
      : `указано «${p.edgeTreatment}», допустимо: ${ALLOWED_EDGE.join(', ')}`,
    edge === '' ? 'вид обработки кромки' : undefined)

  return out
}

export type PartVerdict = {
  verdict: 'ok' | 'reject' | 'unknown'
  failed: RuleResult[]
  notCheckable: RuleResult[]
  results: RuleResult[]
  thicknessCovered: boolean
}

// Вердикт трёхзначный намеренно. «unknown» — не мягкое «ok»: это значит, что
// данных для проверки нет, и деталь должен посмотреть человек. Сводить его к
// «ok» означало бы продать то, что закалочник вернёт боем.
export function verdictFor(p: PartGeometry): PartVerdict {
  const results = checkPart(p)
  const failed = results.filter((r) => r.status === 'fail')
  const notCheckable = results.filter((r) => r.status === 'not_checkable')
  const covered = thicknessCovered(p.thickness)
  const verdict: PartVerdict['verdict'] =
    failed.length > 0 ? 'reject' : notCheckable.length > 0 || !covered ? 'unknown' : 'ok'
  return { verdict, failed, notCheckable, results, thicknessCovered: covered }
}
