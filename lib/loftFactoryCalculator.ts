// Себестоимость лофт-изделий для B2B по реальному конструктиву цеха:
// несущий профиль 40×20×1.5; штапик 15×15×1.5 С ДВУХ СТОРОН стекла — одна
// сторона приваривается, вторая прикручивается через бонки с резьбой в 40×20;
// на штапик клеится Е-уплотнитель (оконный) с обеих сторон; стекло 4 мм.
// Работа сварщика — ₽/м² изделия; покраска порошковая по RAL — ₽/печку
// (один лофт помещается в одну печку). Ставки — из таблицы loft_rates.
// Детерминированный чистый TypeScript — никакого LLM в ценах.

export type LoftRates = Record<string, number>

export type LoftConstruction = 'fixed' | 'swing' | 'sliding'
export type LoftHandle = 'corner' | 'push'   // уголок 25×25 | нажимная с замком

export type LoftFactoryInputs = {
  widthMm: number             // проём, ширина
  heightMm: number            // проём, высота
  construction: LoftConstruction
  doors: number               // подвижных створок (распашных дверей / раздвижных)
  fixedParts: number          // глухих частей (для fixed — общее число секций)
  rows: number                // стёкол по вертикали в створке/секции
  handle: LoftHandle          // для swing
  softClose: boolean          // для sliding
  // Деталировка: ширины стёкол по горизонтали, мм (0914-4: 420, 1150, 420). Пусто —
  // делим проём поровну, как раньше. Равные секции — удобное допущение для прикидки,
  // но у реальных перегородок панели почти всегда разной ширины.
  paneWidthsMm?: number[]
  // Стойки 40×20 между секциями. У стационарной перегородки их по умолчанию НЕТ:
  // на чертеже 0914-4 одна рама по периметру, а секции делит только штапик.
  mullions?: boolean
  // Отверстия из деталировки — перекрывают расчёт по шагу (на чертеже 28 и 11).
  bonkaPointsOverride?: number
  anchorPointsOverride?: number
  glassCostPerM2: number
  glassName: string
  // Стекло опционально: цех продаёт и голый каркас (заказчик стеклит сам либо
  // стекло считается отдельной позицией). Без него не считаем ни само стекло,
  // ни закалку, ни остекление-сборку — этой работы физически не будет.
  withGlass?: boolean
  tempering: boolean
  temperingCostPerM2: number
}

export type LoftCostLine = { name: string; qty: number; unit: string; price: number; total: number; note?: string }

export type LoftFactoryResult = {
  areaM2: number
  profileM: number        // пог.м трубы 40×20
  shtapikM: number        // пог.м трубы 15×15 (обе стороны)
  bonkaPoints: number     // точек крепежа штапика (бонка+винт+отверстие)
  anchorPoints: number    // точек крепления рамы к стене/полу
  glassCount: number
  glassAreaM2: number
  /** Размеры стёкол по деталировке: что уйдёт в раскрой и в чертёж. */
  glassPanes: { widthMm: number; heightMm: number; qty: number }[]
  weightKg: number
  costLines: LoftCostLine[]
  totalCost: number
  /** Чего не хватает в справочнике ставок, хотя конструктив этого требует. */
  missing: string[]
  spec: string
}

// Конструктивные константы (мм) — сверены с чертежом Л-30-05:
// проём 1288 при двух створках → полотно 614 (суммарный зазор 60).
const PROFILE = 40           // видимая сторона несущей трубы
const GAP_BASE = 30          // зазоры к коробке (сумма боковых)
const GAP_PER_LEAF = 15      // зазор на створку/стык
const DOOR_H_OFFSET = 50     // высота створки = H − (короб сверху + зазор снизу)
const GLASS_REBATE = 15      // запуск стекла за штапик, на сторону
const BONKA_STEP = 300       // шаг точек крепежа штапика, мм
// Вес, кг/пог.м: 40×20×1.5 ≈ 1.35; 15×15×1.5 ≈ 0.63; стекло 4 мм = 10 кг/м²
const W_PROFILE = 1.35
const W_SHTAPIK = 0.63

const r2 = (n: number) => Math.round(n * 100) / 100

export function calcLoftFactory(p: LoftFactoryInputs, rates: LoftRates): LoftFactoryResult | null {
  const W = p.widthMm, H = p.heightMm
  if (W <= 0 || H <= 0) return null
  const rate = (k: string) => Number(rates[k]) || 0
  const rows = Math.max(1, p.rows)
  const doors = p.construction === 'fixed' ? 0 : Math.max(0, p.doors)
  const fixedParts = p.construction === 'fixed' ? Math.max(1, p.fixedParts) : Math.max(0, p.fixedParts)
  const leaves = doors + fixedParts        // всех «рам» в проёме
  if (leaves < 1) return null

  // ── Геометрия ──────────────────────────────────────────────────────────
  const missing: string[] = []
  const isFixed = p.construction === 'fixed'
  // Обвязка проёма: распашная — П-образная коробка (2H + W); остальные — контур.
  const frameMm = p.construction === 'swing' ? 2 * H + W : 2 * (W + H)

  // Стёкла и штапик.
  //
  // Стационарная перегородка (сверено с чертежом 0914-4, рама 2050×2624, стёкла
  // 420/1150/420 × 2574): рама ОДНА, по периметру проёма, а секции делит только штапик.
  // Прежняя модель строила раму 40×20 вокруг каждой секции и давала на этом изделии
  // 28,7 пог.м трубы вместо 9,35 — втрое больше металла, которого в изделии нет.
  // У распашной и раздвижной створка — настоящая рама, поэтому там прежний расчёт.
  let profileM: number
  let glassW: number[]          // ширины стёкол, мм
  let glassHeightMm: number
  let leafW = 0, leafH = 0

  if (isFixed) {
    const innerW = W - 2 * PROFILE
    const innerH = H - 2 * PROFILE
    if (innerW <= 0 || innerH <= 0) return null
    // Стекло заходит за штапик: ширина поля стекла = просвет + запуск с двух сторон.
    const spanW = innerW + 2 * GLASS_REBATE
    const given = (p.paneWidthsMm ?? []).map(Number).filter(n => Number.isFinite(n) && n > 0)
    glassW = given.length ? given : Array.from({ length: fixedParts }, () => spanW / fixedParts)
    glassHeightMm = (innerH + 2 * GLASS_REBATE - (rows - 1) * PROFILE) / rows
    if (glassHeightMm <= 0) return null
    // Стойки 40×20 между секциями — только если их действительно варят.
    const mullionsMm = p.mullions ? (glassW.length - 1) * innerH : 0
    const barsMm = (rows - 1) * innerW
    profileM = (frameMm + mullionsMm + barsMm) / 1000
  } else {
    // Сверено с чертежом Л-30-05: проём 1288, две створки → полотно 614 (зазор 60).
    leafW = (W - GAP_BASE - GAP_PER_LEAF * leaves) / leaves
    leafH = H - DOOR_H_OFFSET
    if (leafW <= PROFILE * 3 || leafH <= PROFILE * 3) return null
    const leafFrameMm = leaves * 2 * (leafW + leafH)
    const innerW = leafW - 2 * PROFILE
    const innerH = leafH - 2 * PROFILE
    const gh = (innerH - (rows - 1) * PROFILE) / rows
    if (innerW <= 0 || gh <= 0) return null
    glassW = Array.from({ length: leaves }, () => innerW + 2 * GLASS_REBATE)
    glassHeightMm = gh + 2 * GLASS_REBATE
    profileM = (frameMm + leafFrameMm + leaves * (rows - 1) * innerW) / 1000
  }

  const glassCount = glassW.length * rows
  const gH = glassHeightMm / 1000
  const glassAreaNetM2 = glassW.reduce((s, w) => s + (w / 1000) * gH, 0) * rows
  const glassPerimM = glassW.reduce((s, w) => s + 2 * (w / 1000 + gH), 0) * rows

  // Штапик 15×15 с ДВУХ сторон стекла. Считаем СЕТКОЙ, а не периметром каждого стекла:
  // между соседними стёклами штапик один на обе панели, и периметр по отдельности
  // засчитал бы этот стык дважды (на 0914-4 это +31 % трубы).
  const fieldW = glassW.reduce((s, w) => s + w, 0)
  const fieldH = glassHeightMm * rows
  const gridPerFaceMm = isFixed
    ? 2 * (fieldW + fieldH) + (glassW.length - 1) * fieldH + (rows - 1) * fieldW
    : glassPerimM * 1000   // у створок каждое стекло в своей раме — стыков нет
  const shtapikM = (gridPerFaceMm * 2) / 1000
  // Бонки — только на прикрутной грани (вторая приваривается), шаг из справочника.
  const bonkaStep = rate('bonka_step_mm') > 0 ? rate('bonka_step_mm') : BONKA_STEP
  const bonkaPoints = p.bonkaPointsOverride != null && p.bonkaPointsOverride >= 0
    ? Math.round(p.bonkaPointsOverride)
    : Math.ceil(gridPerFaceMm / bonkaStep)
  // Крепление рамы к стене/полу (на чертеже 11 отверстий + анкер Ø25×95).
  const anchorStep = rate('anchor_step_mm') > 0 ? rate('anchor_step_mm') : 0
  const anchorPoints = p.anchorPointsOverride != null && p.anchorPointsOverride >= 0
    ? Math.round(p.anchorPointsOverride)
    : (anchorStep > 0 ? Math.ceil(frameMm / anchorStep) : 0)
  // К стене/полу крепится любая перегородка. Ни числа из деталировки, ни шага в
  // справочнике — это пробел, а не «креплений нет».
  if (anchorPoints === 0) missing.push('Крепление рамы к стене/полу: нет числа из деталировки и шага anchor_step_mm в справочнике')
  // Е-уплотнитель на оба штапика
  const sealM = shtapikM
  // Притвор (полоса 30×2) — на распашных дверях
  const pritvorM = p.construction === 'swing' && doors > 0 ? (doors * leafH) / 1000 : 0

  const lines: LoftCostLine[] = []

  // ── Металл по сечениям ────────────────────────────────────────────────
  lines.push({
    name: 'Труба 40×20×1,5 (обвязка, рамы, перемычки)', qty: r2(profileM), unit: 'пог.м',
    price: rate('profile_40x20'), total: Math.round(profileM * rate('profile_40x20')),
    note: isFixed
      ? `рама по периметру ${r2(frameMm / 1000)}${p.mullions ? ' + стойки между секциями' : ' (секции делит штапик)'}`
      : `обвязка ${r2(frameMm / 1000)} + рамы створок + перемычки`,
  })
  lines.push({
    name: 'Штапик 15×15×1,5 (с двух сторон стекла)', qty: r2(shtapikM), unit: 'пог.м',
    price: rate('profile_shtapik'), total: Math.round(shtapikM * rate('profile_shtapik')),
  })
  if (bonkaPoints > 0 && rate('bonka') > 0) lines.push({
    name: 'Бонки, винты, сверловка', qty: bonkaPoints, unit: 'точка',
    price: rate('bonka'), total: Math.round(bonkaPoints * rate('bonka')),
    note: p.bonkaPointsOverride != null ? 'из деталировки' : `шаг ${bonkaStep} мм`,
  })
  if (anchorPoints > 0) {
    if (rate('anchor_point') > 0) lines.push({
      name: 'Крепление рамы к стене/полу (анкер, сверловка)', qty: anchorPoints, unit: 'точка',
      price: rate('anchor_point'), total: Math.round(anchorPoints * rate('anchor_point')),
      note: p.anchorPointsOverride != null ? 'из деталировки' : `шаг ${anchorStep} мм`,
    })
    else missing.push('Крепление рамы к стене/полу: нет ставки anchor_point в справочнике лофта')
  }
  if (pritvorM > 0 && rate('strip_pritvor') > 0) lines.push({
    name: 'Притвор — полоса 30×2', qty: r2(pritvorM), unit: 'пог.м',
    price: rate('strip_pritvor'), total: Math.round(pritvorM * rate('strip_pritvor')),
  })
  if (rate('seal') > 0) lines.push({
    name: 'Е-уплотнитель (обе стороны)', qty: r2(sealM), unit: 'пог.м',
    price: rate('seal'), total: Math.round(sealM * rate('seal')),
  })

  // ── Фурнитура по типу конструкции ─────────────────────────────────────
  const specParts: string[] = []
  if (p.construction === 'swing' && doors > 0) {
    const hingesPerLeaf = leafH >= 2300 ? 3 : 2
    const hinges = hingesPerLeaf * doors
    if (rate('hinge') > 0) lines.push({ name: 'Петли приварные', qty: hinges, unit: 'шт', price: rate('hinge'), total: Math.round(hinges * rate('hinge')) })
    if (p.handle === 'push' && rate('push_handle') > 0)
      lines.push({ name: 'Ручка нажимная с замком', qty: doors, unit: 'шт', price: rate('push_handle'), total: Math.round(doors * rate('push_handle')) })
    else if (rate('handle_set') > 0)
      lines.push({ name: 'Ручки (уголок 25×25)', qty: doors, unit: 'створка', price: rate('handle_set'), total: Math.round(doors * rate('handle_set')) })
    specParts.push(`распашная · ${doors} дв.${fixedParts ? ` + ${fixedParts} глух.` : ''}`,
      p.handle === 'push' ? 'ручка нажимная с замком' : 'ручка-уголок')
  } else if (p.construction === 'sliding' && doors > 0) {
    if (rate('track_kit') > 0) lines.push({ name: 'Раздвижная система (трек-комплект)', qty: doors, unit: 'створка', price: rate('track_kit'), total: Math.round(doors * rate('track_kit')) })
    if (p.softClose && rate('soft_close') > 0) lines.push({ name: 'Доводчик', qty: doors, unit: 'шт', price: rate('soft_close'), total: Math.round(doors * rate('soft_close')) })
    specParts.push(`раздвижная · ${doors} ств.${fixedParts ? ` + ${fixedParts} глух.` : ''}`, p.softClose ? 'с доводчиком' : 'без доводчика')
  } else {
    specParts.push(`стационарная · ${glassW.length} секц.${p.mullions ? ' со стойками 40×20' : ''}`)
  }

  // ── Стекло ────────────────────────────────────────────────────────────
  const withGlass = p.withGlass !== false
  const waste = 1 + Math.max(0, rate('glass_waste_pct')) / 100
  const glassAreaM2 = withGlass ? glassAreaNetM2 * waste : 0
  // Размеры стёкол — как в деталировке: по ним режут и по ним же сверяют чертёж.
  const sizes = new Map<string, { widthMm: number; heightMm: number; qty: number }>()
  for (const w of glassW) {
    const key = `${Math.round(w)}×${Math.round(glassHeightMm)}`
    const cur = sizes.get(key)
    if (cur) cur.qty += rows
    else sizes.set(key, { widthMm: Math.round(w), heightMm: Math.round(glassHeightMm), qty: rows })
  }
  const glassPanes = [...sizes.values()]
  if (withGlass) lines.push({
    name: p.glassName, qty: r2(glassAreaM2), unit: 'м²', price: p.glassCostPerM2,
    total: Math.round(glassAreaM2 * p.glassCostPerM2),
    note: `${glassPanes.map(g => `${g.qty}×${g.widthMm}×${g.heightMm}`).join(', ')}, отход ${rate('glass_waste_pct')}%`,
  })
  if (withGlass && p.tempering && p.temperingCostPerM2 > 0)
    lines.push({ name: 'Закалка', qty: r2(glassAreaM2), unit: 'м²', price: p.temperingCostPerM2, total: Math.round(glassAreaM2 * p.temperingCostPerM2) })
  // Полировка кромки по периметру — требование чертежа. Нет ставки — говорим прямо,
  // а не считаем в ноль: молча пропущенная работа занижает себестоимость.
  if (withGlass) {
    if (rate('glass_edge_m') > 0) lines.push({
      name: 'Полировка кромки стекла по периметру', qty: r2(glassPerimM), unit: 'пог.м',
      price: rate('glass_edge_m'), total: Math.round(glassPerimM * rate('glass_edge_m')),
    })
    else missing.push('Полировка кромки стекла: нет ставки glass_edge_m в справочнике лофта')
  }

  // ── Работы ────────────────────────────────────────────────────────────
  const metalM = profileM + shtapikM + pritvorM
  const areaM2 = (W * H) / 1_000_000
  if (rate('consumables_m') > 0)
    lines.push({ name: 'Расходники (диски, проволока, грунт)', qty: r2(metalM), unit: 'пог.м металла', price: rate('consumables_m'), total: Math.round(metalM * rate('consumables_m')) })
  if (rate('weld_m2') > 0)
    lines.push({ name: 'Работа сварщика', qty: r2(areaM2), unit: 'м²', price: rate('weld_m2'), total: Math.round(areaM2 * rate('weld_m2')) })
  if (rate('paint_oven') > 0)
    lines.push({ name: 'Покраска порошковая (RAL)', qty: 1, unit: 'печка', price: rate('paint_oven'), total: Math.round(rate('paint_oven')) })
  // Сборка — ₽/м² изделия (ставка glazing_m2); старая ставка ₽/стекло — фолбэк
  if (withGlass && rate('glazing_m2') > 0)
    lines.push({ name: 'Остекление и сборка', qty: r2(areaM2), unit: 'м²', price: rate('glazing_m2'), total: Math.round(areaM2 * rate('glazing_m2')) })
  else if (withGlass && rate('glazing_glass') > 0)
    lines.push({ name: 'Остекление и сборка', qty: glassCount, unit: 'стекло', price: rate('glazing_glass'), total: Math.round(glassCount * rate('glazing_glass')) })

  const totalCost = lines.reduce((s, l) => s + l.total, 0)
  const weightKg = profileM * W_PROFILE + shtapikM * W_SHTAPIK + (withGlass ? glassAreaNetM2 * 10 : 0)

  return {
    areaM2: r2(areaM2),
    profileM: r2(profileM),
    shtapikM: r2(shtapikM),
    bonkaPoints,
    anchorPoints,
    glassCount,
    glassAreaM2: r2(glassAreaM2),
    glassPanes,
    weightKg: Math.round(weightKg * 10) / 10,
    costLines: lines,
    totalCost: Math.round(totalCost),
    missing,
    spec: [
      ...specParts,
      isFixed
        ? `стёкла ${glassPanes.map(g => `${g.qty}×${g.widthMm}`).join(' + ')} × ${Math.round(glassHeightMm)}`
        : `створка ${Math.round(leafW)}×${Math.round(leafH)}`,
      withGlass ? `${rows} стекла по вертикали` : null,
      withGlass ? p.glassName : 'без стекла (каркас)',
      withGlass && p.tempering ? 'закалка' : null,
      'покраска RAL',
    ].filter(Boolean).join(' · '),
  }
}
