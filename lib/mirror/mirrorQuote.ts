// Движок зеркала: геометрия → количества → себестоимость (маршрут Зеркала 2.0).
// Чистая функция без Supabase и React: данные приходят готовыми, наружу уходит
// спецификация строками. Считает КОЛИЧЕСТВА, а не «метры × цена»:
//   • лента — целыми бухтами (5 м), профиль/рассеиватель — целыми хлыстами;
//   • блок питания подбирается с запасом мощности 30% (загрузка ≤ 70%).
// Чего нет в справочнике — попадает в missing[], а не молча в ноль: занижение
// на пустой позиции уже стоило нам денег на душевых.
//
// ТИП ПОДСВЕТКИ — ядро изделия (слова владельца 04.09.2026):
//   • aura   — свечение ЗА зеркалом на стену: лента по тыльному периметру,
//              профиль-рассеиватель НЕ нужен;
//   • front  — свет на лицо через ПЕСКОСТРУЙНУЮ полосу: лента в профиле с
//              рассеивателем + сама песочка;
//   • both   — обе сразу: ДВЕ ленты, суммарная мощность на один блок с запасом,
//              и надбавка за сборку (второй контур).

export type MirrorShape = 'rect' | 'circle' | 'oval'
export type MirrorSides = { top: boolean; bottom: boolean; left: boolean; right: boolean }
export type MirrorControl = 'none' | 'button' | 'sensor' | 'wave'
export type MirrorFrameKind = 'none' | 'vetro' | 'metal' | 'ushape'
export type MirrorLightMode = 'none' | 'aura' | 'front' | 'both'

export type MirrorComponent = {
  id: number
  component_type: string          // led_strip | power_supply | diffuser | frame | button | sensor | wire | connector | dimmer | heating | sandblast | assembly
  name: string
  voltage: number | null
  power_per_meter: number | null
  max_power: number | null
  cost_price: number
  unit: string | null
  pack_length_m: number | null
  sort_order?: number | null      // порядок в справочнике = что берём по умолчанию
}

export type MirrorQuoteInput = {
  width: number                   // мм
  height: number                  // мм
  shape: MirrorShape
  lightMode: MirrorLightMode
  sides: MirrorSides
  voltage: 12 | 24
  kelvin?: number
  heating?: { name: string; perMirror: number }
  control: MirrorControl
  frame: MirrorFrameKind
  glassCost: number               // зеркало — по закупке, считает lib/mirror/mirrorCost
  quantity?: number               // одинаковых зеркал; строки — итог на все штуки (бухты и хлысты — на заказ)
}

export type MirrorLine = {
  role: string
  label: string
  qty: number
  unit: string
  unitPrice: number
  total: number
  note?: string
  contour?: 'aura' | 'front'      // к какому контуру относится строка (у «обеих» видно)
  own?: boolean                   // работа цеха на окладе: показываем, в себестоимость заказа не входит
}
export type MirrorMissing = { role: string; label: string; reason: 'нет позиции' | 'нет цены' | 'не хватает мощности' }

export type MirrorQuote = {
  areaM2: number
  perimeterM: number
  lightingM: number               // суммарная длина подсветки по всем контурам
  lines: MirrorLine[]
  hardwareCost: number
  glassCost: number
  directCost: number
  missing: MirrorMissing[]
  complete: boolean
}

// Запас мощности блока питания: лента грузит его максимум на 70% (владелец: 30–40%).
export const PSU_LOAD = 0.7
const r2 = (n: number) => Math.round(n * 100) / 100

export function mirrorGeometry(width: number, height: number, shape: MirrorShape) {
  const w = Math.max(0, width) / 1000, h = Math.max(0, height) / 1000
  if (shape === 'circle') {
    const r = Math.min(w, h) / 2
    return { areaM2: r2(Math.PI * r * r), perimeterM: r2(2 * Math.PI * r) }
  }
  if (shape === 'oval') {
    const a = w / 2, b = h / 2
    // Периметр эллипса по Рамануджану — та же формула, что в старом движке.
    const per = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)))
    return { areaM2: r2(Math.PI * a * b), perimeterM: r2(per) }
  }
  return { areaM2: r2(w * h), perimeterM: r2(2 * (w + h)) }
}

// Длина одного контура подсветки — по выбранным сторонам. Старый экран считал по
// всему периметру даже когда свет с одной стороны, и завышал ленту и профиль.
export function lightingLength(width: number, height: number, shape: MirrorShape, sides: MirrorSides): number {
  const g = mirrorGeometry(width, height, shape)
  if (shape !== 'rect') {
    const n = [sides.top, sides.bottom, sides.left, sides.right].filter(Boolean).length
    return n >= 4 ? g.perimeterM : r2(g.perimeterM * (n / 4))   // дуга по долям контура
  }
  const w = width / 1000, h = height / 1000
  return r2((sides.top ? w : 0) + (sides.bottom ? w : 0) + (sides.left ? h : 0) + (sides.right ? h : 0))
}

// Сколько целых упаковок нужно на длину. Нет длины упаковки — считаем погонно.
export function packs(lengthM: number, packLengthM: number | null): { qty: number; byPack: boolean } {
  if (!packLengthM || packLengthM <= 0) return { qty: r2(lengthM), byPack: false }
  return { qty: Math.max(1, Math.ceil(lengthM / packLengthM)), byPack: true }
}

// Блок питания: нужная мощность с запасом, дальше самый слабый подходящий.
export function pickPsu(comps: MirrorComponent[], voltage: number, needW: number) {
  const target = needW / PSU_LOAD
  const fit = comps
    .filter(c => c.component_type === 'power_supply' && (c.voltage ?? voltage) === voltage && (c.max_power ?? 0) > 0)
    .sort((a, b) => (a.max_power ?? 0) - (b.max_power ?? 0))
  const ok = fit.find(c => (c.max_power ?? 0) >= target)
  return { psu: ok ?? fit[fit.length - 1] ?? null, targetW: r2(target), enough: !!ok }
}

// Вид позиции ищем по нескольким кодам: в справочнике уже жили русские вкладки
// («кнопка»), а новые заведены латиницей — принимаем оба, чтобы не терять позиции.
//
// Берём ПЕРВУЮ ПО ПОРЯДКУ справочника, а не самую дешёвую: «дешёвая» — правило,
// которое я придумал за владельца, и оно выбирало ленту 5050 за 58 ₽ вместо
// рабочей 2835 за 88 ₽. Что ставить по умолчанию — решает порядок в админке.
const first = (comps: MirrorComponent[], types: string[], voltage?: number) =>
  comps.filter(c => types.includes(c.component_type) && (voltage == null || c.voltage == null || c.voltage === voltage))
       .sort((a, b) => (a.sort_order ?? 999) - (b.sort_order ?? 999) || a.cost_price - b.cost_price)[0] ?? null

// Совместимость со старыми снимками: раньше был флаг lighting:boolean без типа.
export function normalizeLightMode(input: { lightMode?: MirrorLightMode; lighting?: boolean }): MirrorLightMode {
  if (input.lightMode) return input.lightMode
  return input.lighting ? 'aura' : 'none'
}

export function calcMirrorQuote(
  input: MirrorQuoteInput,
  comps: MirrorComponent[],
  frameRates: Record<string, number>,
): MirrorQuote {
  const { areaM2, perimeterM } = mirrorGeometry(input.width, input.height, input.shape)
  const mode = input.lightMode
  const hasAura = mode === 'aura' || mode === 'both'
  const hasFront = mode === 'front' || mode === 'both'
  const contourM = (hasAura || hasFront) ? lightingLength(input.width, input.height, input.shape, input.sides) : 0

  const n = Math.max(1, Math.floor(input.quantity ?? 1))
  const lines: MirrorLine[] = []
  const missing: MirrorMissing[] = []
  const add = (role: string, label: string, qty: number, unit: string, unitPrice: number, note?: string, contour?: 'aura' | 'front', own?: boolean) => {
    if (qty <= 0 || unitPrice <= 0) return
    lines.push({ role, label, qty, unit, unitPrice, total: Math.round(qty * unitPrice), note, contour, ...(own ? { own } : {}) })
  }
  // Штучная позиция на все зеркала заказа.
  const each = (role: string, label: string, unitPrice: number, note?: string, contour?: 'aura' | 'front', own?: boolean) =>
    add(role, label, n, 'шт', unitPrice, note, contour, own)

  // Одна лента на контур; у «обеих» два контура одинаковой длины по тем же сторонам.
  let totalWattsNeed = 0
  if (input.heating) {
    const { name, perMirror } = input.heating
    const heater = comps.find(c => c.component_type === 'heating' && c.name === name)
    if (!heater || !Number.isSafeInteger(perMirror) || perMirror <= 0) {
      missing.push({ role: 'heating', label: 'Уточните модель и количество нагревателей на зеркало', reason: 'нет позиции' })
    } else if (!(heater.cost_price > 0)) {
      missing.push({ role: 'heating', label: name, reason: 'нет цены' })
    } else {
      add('heating', name, perMirror * n, 'шт', heater.cost_price)
      if (heater.voltage === 12 || heater.voltage === 24) missing.push({ role: 'heating_supply', label: 'Проверить отдельное питание низковольтного подогрева', reason: 'не хватает мощности' })
    }
  }
  const strips = input.kelvin == null ? comps : comps.filter(c =>
    Number(c.name.match(/(\d{4,5})\s*[KК]/i)?.[1]) === input.kelvin)
  const strip = (hasAura || hasFront) ? first(strips, ['led_strip'], input.voltage) : null

  const addStrip = (contour: 'aura' | 'front') => {
    if (contourM <= 0) return
    if (!strip) { missing.push({ role: 'led_strip', label: input.kelvin ? `Лента ${input.kelvin} K ${input.voltage} V` : 'Лента', reason: 'нет позиции' }); return }
    const needM = r2(contourM * n)
    const p = packs(needM, strip.pack_length_m)
    add('led_strip', strip.name, p.qty, p.byPack ? 'бухта' : 'пог.м',
      p.byPack ? strip.cost_price * (strip.pack_length_m as number) : strip.cost_price,
      `${contour === 'aura' ? 'аура' : 'фронт'} · нужно ${needM} м${n > 1 ? ` (${contourM} м × ${n})` : ''}${p.byPack ? ` → бухта ${strip.pack_length_m} м` : ''}`,
      contour)
    totalWattsNeed += (strip.power_per_meter ?? 0) * contourM
  }

  if (hasAura) {
    // Аура: лента по тыльному периметру, БЕЗ профиля-рассеивателя (свет на стену).
    addStrip('aura')
  }
  if (hasFront) {
    // Фронт: лента в профиле с рассеивателем + пескоструйная полоса.
    addStrip('front')
    const diff = first(comps, ['diffuser'])
    if (!diff) missing.push({ role: 'diffuser', label: 'Профиль с рассеивателем', reason: 'нет позиции' })
    else {
      const needM = r2(contourM * n)
      const p = packs(needM, diff.pack_length_m)
      add('diffuser', diff.name, p.qty, p.byPack ? 'хлыст' : 'м.п.',
        p.byPack ? diff.cost_price * (diff.pack_length_m as number) : diff.cost_price,
        p.byPack ? `нужно ${needM} м → хлыст ${diff.pack_length_m} м` : undefined, 'front')
    }
    // Песочка — определяющая позиция фронтальной подсветки. Нет цены → пробел,
    // а не молчаливый ноль: фронт без песочки не бывает.
    const sand = first(comps, ['sandblast', 'песок', 'песочка'])
    if (!sand) missing.push({ role: 'sandblast', label: 'Пескоструйная полоса', reason: 'нет цены' })
    else {
      // Цена за метр полосы (unit пог.м) или за м² — считаем по длине полосы.
      add('sandblast', sand.name, r2(contourM * n), sand.unit || 'пог.м', sand.cost_price,
        `полоса ${contourM} м${n > 1 ? ` × ${n}` : ''}`, 'front')
    }
  }

  // Блок питания — на СУММАРНУЮ мощность всех контуров, с запасом. У «обеих» это
  // и есть «усиленный блок»: две ленты складываются, а не берут по блоку на каждую.
  if (hasAura || hasFront) {
    const needW = r2(totalWattsNeed)
    const { psu, targetW, enough } = pickPsu(comps, input.voltage, needW)
    if (!psu) missing.push({ role: 'power_supply', label: 'Блок питания', reason: 'нет позиции' })
    else {
      add('power_supply', psu.name, n, 'шт', psu.cost_price,
        `${mode === 'both' ? 'две ленты ' : ''}${needW} Вт, с запасом ${Math.round((1 - PSU_LOAD) * 100)}% → нужен ${targetW} Вт`)
      if (!enough) missing.push({ role: 'power_supply', label: `Блок питания на ${targetW} Вт`, reason: 'не хватает мощности' })
    }

    // Управление.
    // Датчик взмаха своего вида в справочнике не имеет — ищем по названию, как старый экран.
    if (input.control === 'wave') {
      const wave = comps.filter(c => /взмах|бесконтакт/i.test(c.name) && c.cost_price > 0)
        .sort((a, b) => (a.sort_order ?? 999) - (b.sort_order ?? 999))[0]
      if (!wave) missing.push({ role: 'wave', label: 'Датчик взмаха', reason: 'нет позиции' })
      else each('wave', wave.name, wave.cost_price)
    } else if (input.control !== 'none') {
      const types = input.control === 'sensor' ? ['sensor', 'сенсор'] : ['button', 'кнопка']
      const ctl = first(comps, types)
      if (!ctl) missing.push({ role: types[0], label: input.control === 'sensor' ? 'Сенсор' : 'Кнопка', reason: 'нет позиции' })
      else each(types[0], ctl.name, ctl.cost_price)
    }

    // Провод и коннекторы — НЕ обязательны (в счетах идут с блоком и сенсором).
    const wire = first(comps, ['wire', 'провод'])
    if (wire) {
      const p = packs(Math.max(2, contourM) * n, wire.pack_length_m)
      add('wire', wire.name, p.qty, p.byPack ? 'бухта' : 'м',
        p.byPack ? wire.cost_price * (wire.pack_length_m as number) : wire.cost_price)
    }
    const conn = first(comps, ['connector', 'коннектор'])
    if (conn) add('connector', conn.name, (mode === 'both' ? 4 : 2) * n, 'шт', conn.cost_price)

    // Сборка: наклейка ленты, пайка, установка выключателя. Сборщик на окладе
    // (владелец 09.12.2026) — строка видна, но в себестоимость заказа не входит.
    const asm = first(comps, ['assembly', 'сборка'])
    if (asm) add('assembly', asm.name, (mode === 'both' ? 2 : 1) * n, asm.unit || 'шт', asm.cost_price,
      `${mode === 'both' ? 'два контура · ' : ''}оклад, не в себестоимости`, undefined, true)

    // Скрытый каркас прямоугольного зеркала с подсветкой: алюминиевая труба по периметру,
    // на ней зеркало отходит от стены. Круг и овал садятся на подложку (её считает mirrorCost),
    // зеркало в раме держит рама. +10% на запил.
    if (input.shape === 'rect' && input.frame === 'none') {
      const box = first(comps, ['frame'])
      if (!box) missing.push({ role: 'carcass', label: 'Скрытый каркас (профиль)', reason: 'нет позиции' })
      else {
        const needM = r2(perimeterM * 1.1 * n)
        const p = packs(needM, box.pack_length_m)
        add('carcass', box.name, p.qty, p.byPack ? 'хлыст' : 'м.п.',
          p.byPack ? box.cost_price * (box.pack_length_m as number) : box.cost_price,
          `каркас · нужно ${needM} м${p.byPack ? ` → хлыст ${box.pack_length_m} м` : ''}`)
      }
    }
  }

  // Рамка.
  if (input.frame === 'vetro') {
    const fr = first(comps, ['frame'])
    if (!fr) missing.push({ role: 'frame', label: 'Профиль рамки', reason: 'нет позиции' })
    else {
      const needM = r2(perimeterM * n)
      const p = packs(needM, fr.pack_length_m)
      add('frame', fr.name, p.qty, p.byPack ? 'хлыст' : 'м.п.',
        p.byPack ? fr.cost_price * (fr.pack_length_m as number) : fr.cost_price,
        p.byPack ? `периметр ${needM} м → хлыст ${fr.pack_length_m} м` : undefined)
    }
  } else if (input.frame === 'metal') {
    // Металлическая рама (владелец 09.12.2026, на зеркало): металл ~1 000, резка на ЧПУ у соседей
    // ~1 000, сварка — газ и расходники до 1 000, покраска RAL ~4 000. Сварщик и сборка — оклад:
    // видны строкой, в себестоимость заказа не входят. Рама — отдельная позиция от зеркала.
    for (const [key, label] of [['metal', 'Металл на раму'], ['cutting', 'Резка на ЧПУ (подряд)'], ['frame_consumables', 'Сварка: газ и расходники'], ['painting', 'Покраска RAL']] as const) {
      const v = frameRates[key] ?? 0
      if (v > 0) each('frame_metal', label, v)
      else missing.push({ role: 'frame_metal', label, reason: 'нет цены' })
    }
    for (const [key, label] of [['welding', 'Сварка (работа)'], ['assembly', 'Сборка в раме']] as const) {
      const v = frameRates[key] ?? 0
      if (v > 0) each('frame_metal', label, v, 'оклад, не в себестоимости', undefined, true)
    }
  } else if (input.frame === 'ushape') {
    missing.push({ role: 'frame_ushape', label: 'П-образный профиль', reason: 'нет цены' })
  }

  const hardwareCost = lines.filter(l => !l.own).reduce((s, l) => s + l.total, 0)
  const contours = (hasAura ? 1 : 0) + (hasFront ? 1 : 0)
  return {
    areaM2, perimeterM, lightingM: r2(contourM * contours),
    lines, hardwareCost, glassCost: input.glassCost,
    directCost: Math.round(hardwareCost + input.glassCost),
    missing, complete: missing.length === 0,
  }
}
