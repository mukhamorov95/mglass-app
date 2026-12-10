// Себестоимость изделий цеха для сметчика — тот же расчёт, что у «Заявок B2B»
// (lib/b2bFactoryProducts: зеркало с подсветкой, металлическая рама, фацет, пескоструй;
// лофт-каркас по конструктиву цеха, ставки loft_rates). Прогон 09.12.2026: без него
// сметчик спрашивал менеджера цену комплекта подсветки, рамы и каркаса лофта,
// хотя всё это приложение уже считает. Цену клиенту по-прежнему считает lib/smeta.

import { createServiceClient } from '@/lib/supabase-service'
import { calcFactoryLoft, loadFactoryData, type FactoryQuote } from '@/lib/b2bFactoryProducts'
import { loadMirrorPricingData, mirrorCost } from '@/lib/mirror/mirrorCost'
import { mirrorChain } from '@/lib/mirror/mirrorChain'
import type { CostLine } from '@/lib/smeta'
import type { MirrorControl, MirrorFrameKind, MirrorLightMode, MirrorShape } from '@/lib/mirror/mirrorQuote'
import { prepPricedMaterials } from '@/lib/b2bMaterialPricing'
import { calcItem, effectiveItemTotal, type B2BOrderItem } from '@/lib/b2bCalculator'
import { loadB2BRates } from '@/lib/b2b/rates'
import { MGLASS_CLIENT_IDS } from '@/lib/b2bScope'
import type { B2BMaterial } from '@/lib/types'
import { ToolInputError } from './errors'
import type { ToolDef } from './tools'

const num = (v: unknown) => (v == null || v === '' ? undefined : Number.isFinite(Number(v)) ? Number(v) : undefined)
const mm = (v: unknown, name: string) => {
  const n = num(v)
  if (n == null || n <= 0) throw new ToolInputError(`${name}: размер в мм`)
  return Math.round(n)
}

// Что отдаём сметчику: «как платим» для M-Glass — внутренняя цена производства
// (себестоимость цеха + надбавка передачи), плюс состав себестоимости для note.
export function shapeQuote(q: FactoryQuote, quantity: number) {
  return {
    label: q.label,
    spec: q.spec,
    quantity,
    cost_for_mglass_piece: q.transferPricePiece,
    cost_for_mglass_total: q.transferPricePiece * quantity,
    factory_cost_piece: q.factoryCostPiece,
    cost_lines: q.costLines ?? [],
    missing: q.missing ?? [],
    complete: (q.missing ?? []).length === 0,
  }
}

// Зеркало — розничный «Расчёт» (/calculator/build, lib/mirror/mirrorCost) и его цепочка
// цены ООО → ИП → розница (lib/mirror/mirrorChain, владелец 09.12.2026):
//   производство ООО — только переменные закупки (стекло, подсветка, рама, упаковка) + брак;
//   сборка, кромка, сварка — цех на окладе (own), в себестоимость не идут;
//   себестоимость ИП = прайс ООО на цели ООО − скидка M-Glass. Это и есть «как платим» для сметы.
// Прогон 3 показал: сумма строк вместе с окладом давала 6 056 ₽ вместо цепочки «Расчёта».
// Фацет и пескоструй «Расчёт» не считает — их строки из справочников (facet_prices,
// пескоструй B2B) идут в производство ООО той же цепочкой.
type ChainLine = CostLine
async function retailMirror(a: Record<string, unknown>, w: number, h: number, qty: number) {
  const db = createServiceClient()
  const data = await loadMirrorPricingData(db)
  const sidesRaw = typeof a.light_sides === 'string' ? a.light_sides.split(',').map(x => x.trim()).filter(Boolean) : []
  const sides = sidesRaw.length
    ? { top: sidesRaw.includes('top'), bottom: sidesRaw.includes('bottom'), left: sidesRaw.includes('left'), right: sidesRaw.includes('right') }
    : { top: true, bottom: true, left: true, right: true }
  const lightMode: MirrorLightMode = a.light_mode === 'front' || a.light_mode === 'both' ? a.light_mode
    : a.lighting === true ? 'aura' : 'none'
  const control: MirrorControl = a.button === 'sensor' || a.button === 'wave' ? 'sensor' : a.button === 'button' ? 'button' : 'none'
  const frame: MirrorFrameKind = a.metal_frame === true ? 'metal' : a.frame === 'vetro' || a.frame === 'ushape' ? a.frame : 'none'
  const shape: MirrorShape = a.shape === 'circle' || a.shape === 'oval' ? a.shape : 'rect'
  const r = mirrorCost(data, {
    width: w, height: h, thickness: num(a.mirror_mm) ?? 4, quantity: qty,
    materialName: typeof a.mirror_name === 'string' && a.mirror_name ? a.mirror_name : undefined,
    kelvin: num(a.light_kelvin) ?? undefined,
    heating: a.heater_name != null || a.heaters_per_mirror != null
      ? { name: String(a.heater_name ?? ''), perMirror: Number(a.heaters_per_mirror) } : undefined,
    shape, lightMode, sides, voltage: num(a.voltage) === 24 ? 24 : 12, control, frame,
  })
  const q = r.quote
  // Те же строки, что mirrorCost отдаёт в цепочку.
  const lines: ChainLine[] = [
    ...(q.glassCost > 0 ? [{ key: 'mirror', label: `Зеркало ${r.mirrorSource ?? ''}`.trim(), amount: q.glassCost, inputVat: true }] : []),
    ...[...q.lines, ...q.laborLines].map(l => ({
      key: l.role, label: l.label, amount: l.total, own: l.own, inputVat: l.role === 'packaging',
      how: `${l.qty} ${l.unit} × ${l.unitPrice} ₽${l.own ? ' (оклад, не в себестоимости)' : ''}`,
    })),
  ]
  const missing = q.missing.map(m => m.label)
  const perimeterM = 2 * (w + h) / 1000 * qty
  const facetMm = num(a.facet_mm)
  if (facetMm) {
    const { data: f } = await db.from('facet_prices').select('cost_price, transport_cost').eq('active', true).eq('type_mm', facetMm).maybeSingle()
    const per = f ? Number((f as { cost_price: number }).cost_price ?? 0) + Number((f as { transport_cost: number | null }).transport_cost ?? 0) : 0
    if (per > 0) lines.push({ key: 'facet', label: `Фацет ${facetMm} мм`, amount: Math.round(per * perimeterM), how: `${perimeterM.toFixed(2)} п.м × ${per} (facet_prices)` })
    else missing.push(`Фацет ${facetMm} мм: нет в справочнике фацета`)
  }
  if (a.sandblast === 'stencil' || a.sandblast === 'full') {
    const { data: sb } = await db.from('b2b_services').select('name, cost_price').ilike('name', '%пескостру%').eq('active', true)
    const rows = (sb ?? []) as { name: string; cost_price: number | null }[]
    const row = rows.find(x => a.sandblast === 'full' ? /полн|матир/i.test(x.name) : /трафар/i.test(x.name)) ?? rows[0]
    const area = w * h / 1e6 * qty
    if (row && Number(row.cost_price) > 0) lines.push({ key: 'sandblast', label: row.name, amount: Math.round(Number(row.cost_price) * area), how: `${area.toFixed(2)} м² × ${row.cost_price}` })
    else missing.push('Пескоструй: нет ставки в справочнике услуг B2B')
  }
  const chainOf = (ls: ChainLine[]) => mirrorChain({
    lines: ls, quantity: qty, ooo: data.smeta.ooo, ip: data.smeta.ip, mgDiscountPct: data.mgDiscount,
  })
  const chain = chainOf(lines)
  missing.push(...chain.missing)
  const isFrame = (l: ChainLine) => l.key === 'frame_metal'
  // Металлическая рама — отдельная позиция КП: своя себестоимость ИП у зеркала и у рамы.
  const parts = frame === 'metal' && lines.some(l => isFrame(l) && !l.own)
    ? [
        { item: `Зеркало ${w}×${h}`, chain: chainOf(lines.filter(l => !isFrame(l))) },
        { item: `Металлическая рама ${w}×${h}`, chain: chainOf(lines.filter(isFrame)) },
      ]
    : [{ item: `Зеркало ${w}×${h}`, chain }]
  const complete = missing.length === 0 && chain.ipCost != null
  const lineLabel = `Изделие у ООО (B2B −${data.mgDiscount}%)`
  return {
    label: `Зеркало ${w}×${h}`,
    quantity: qty,
    source: 'Расчёт (lib/mirror/mirrorCost) → цепочка ООО → ИП (lib/mirror/mirrorChain)',
    cost_for_mglass_total: chain.ipCost?.total ?? null,
    // Готовые строки для smeta_estimate: по одной на позицию КП, брак уже в цене ООО.
    smeta_lines: !complete ? [] : parts.map(p => ({
      item: p.item, label: lineLabel, amount: p.chain.ipCost?.total ?? 0, group: 'product', defect_included: true,
      how: `производство ООО ${p.chain.production.total} ₽ → прайс ООО ${p.chain.oooPrice?.total ?? '—'} ₽ − ${data.mgDiscount}%`,
    })),
    production_ooo: chain.production.total,
    ooo_price: chain.oooPrice?.total ?? null,
    calculator_retail_target: chain.retailTarget?.total ?? null,
    calculator_retail_min: chain.retailMin?.total ?? null,
    production_lines: lines.map(l => ({ name: l.label, total: l.amount, ...(l.own ? { own: true } : {}), how: l.how })),
    missing,
    complete,
  }
}

// Стекло: ИП покупает у ООО по B2B-прайсу со скидкой M-Glass — тот же расчёт, что
// стекло зеркала в «Расчёте» (lib/mirror/mirrorCost) и стекло душевой («от ООО»).
// Закалка, отход, целые листы — по калькулятору B2B (calcItem).
async function glassCost(a: Record<string, unknown>, w: number, h: number, qty: number) {
  const db = createServiceClient()
  const [{ data: mats }, { data: matrix }, { data: mg }, b2bRates] = await Promise.all([
    db.from('b2b_materials').select('*').eq('active', true),
    db.from('glass_price_matrix').select('name,category,price_type,t4,t5,t6,t8,t10,t12,waste_pct'),
    db.from('b2b_clients').select('id,discount_percent').in('id', [...MGLASS_CLIENT_IDS]).maybeSingle(),
    loadB2BRates(db),
  ])
  const glasses = prepPricedMaterials((mats ?? []) as B2BMaterial[], (matrix ?? []) as Array<Record<string, unknown>>)
    .filter(m => m.category !== 'зеркало')
  const thick = num(a.glass_mm) ?? 8
  const want = (typeof a.glass_name === 'string' ? a.glass_name : 'Прозрачное').toLowerCase()
  const sameThick = glasses.filter(m => Math.round(m.thickness) === thick)
  const mat = sameThick.find(m => m.name.toLowerCase().includes(want)) ?? null
  if (!mat) {
    throw new ToolInputError(`Стекла «${want}» ${thick} мм нет в B2B-прайсе. Есть ${thick} мм: ${[...new Set(sameThick.map(m => m.name))].join(', ') || 'ничего'}`)
  }
  const tempered = a.tempered !== false
  const item = calcItem(mat, w, h, qty, mat.waste_percent, tempered, [], false, null, [], false, 2, null, [], true, b2bRates.rates)
  const discount = Number((mg as { discount_percent?: number } | null)?.discount_percent) || 0
  const total = effectiveItemTotal(item as B2BOrderItem, discount)
  return {
    label: `Стекло ${mat.name} ${thick} мм${tempered ? ' закалённое' : ''} ${w}×${h}`,
    quantity: qty,
    cost_for_mglass_total: total,
    cost_for_mglass_piece: Math.round(total / qty),
    how: `B2B-прайс ${Math.round(item.saleIncVat)} ₽ − скидка M-Glass ${discount}% (стекло от ООО)`,
    area_m2: item.totalAreaNet,
    missing: b2bRates.missing,
    complete: b2bRates.missing.length === 0,
  }
}

export const FACTORY_COST_TOOLS: ToolDef[] = [
  {
    name: 'factory_cost',
    title: 'Себестоимость изделия цеха',
    description: 'Себестоимость зеркала, лофт-каркаса или стекла по расчётам приложения. mirror — розничный «Расчёт» (/calculator/build) и его цепочка ООО → ИП: производство ООО (стекло, подсветка, рама, упаковка; сборка и кромка — оклад, не считаются) → прайс ООО → минус скидка M-Glass = себестоимость ИП. В смету переноси smeta_lines как есть (с defect_included: true — брак уже в цене ООО); металлическая рама — отдельной позицией КП, как в smeta_lines. calculator_retail_target — цена «Расчёта» для сверки. glass: стекло от ООО по B2B-прайсу со скидкой M-Glass (закалка, отход — калькулятором B2B), как стекло душевой и зеркала в «Расчёте». loft: каркас по конструктиву (профиль 40×20, штапик, уплотнитель, сварка, покраска), БЕЗ стекла — стекло отдельно: factory_cost product=glass по размеру каждого стекла. Для loft и glass строка сметы «как платим» = cost_for_mglass_total. missing — чего нет в справочниках (только об этом спрашивай менеджера). Монтаж и доставка сюда не входят — их бери из smeta_prices.',
    inputSchema: {
      type: 'object',
      properties: {
        product: { type: 'string', enum: ['mirror', 'loft', 'glass'] },
        glass_name: { type: 'string', description: 'Стекло: Прозрачное, Осветлённое, Матовое… (по умолчанию Прозрачное)' },
        glass_mm: { type: 'number', description: 'Стекло: толщина, по умолчанию 8' },
        tempered: { type: 'boolean', description: 'Стекло: закалка, по умолчанию да' },
        width: { type: 'number', description: 'мм' },
        height: { type: 'number', description: 'мм' },
        quantity: { type: 'number' },
        mirror_name: { type: 'string', description: 'Зеркало: строка матрицы (Серебро, Осветлённое, Тонированное (бронза/графит)…). По умолчанию Серебро' },
        mirror_mm: { type: 'number', description: 'Толщина зеркала, по умолчанию 4' },
        light_kelvin: { type: 'integer', minimum: 1, description: 'Температура ленты по чертежу, K' },
        heater_name: { type: 'string', description: 'Точное название подогрева из справочника без префикса «Подсветка: »' },
        heaters_per_mirror: { type: 'integer', minimum: 1, description: 'Количество нагревателей на одно зеркало' },
        lighting: { type: 'boolean' },
        light_sides: { type: 'string', description: 'Стороны подсветки через запятую: top,bottom,left,right. Пусто — весь периметр' },
        button: { type: 'string', enum: ['none', 'button', 'sensor', 'wave'] },
        facet_mm: { type: 'number', description: 'Фацет: ширина, мм (10, 15, 20). Цена — из справочника фацета' },
        sandblast: { type: 'string', enum: ['none', 'stencil', 'full'] },
        shape: { type: 'string', enum: ['rect', 'circle', 'oval'] },
        light_mode: { type: 'string', enum: ['aura', 'front', 'both'], description: 'Зеркало: тип подсветки (по умолчанию aura, если lighting)' },
        voltage: { type: 'number', enum: [12, 24] },
        metal_frame: { type: 'boolean', description: 'Зеркало в металлической раме' },
        construction: { type: 'string', enum: ['fixed', 'swing', 'sliding'], description: 'Лофт: тип' },
        sections: { type: 'number', description: 'Лофт: глухих секций по ширине' },
        doors: { type: 'number', description: 'Лофт: подвижных створок' },
        rows: { type: 'number', description: 'Лофт: стёкол по высоте в секции (горизонтальных делений + 1)' },
        pane_widths: { type: 'array', items: { type: 'number' }, description: 'Лофт: ширины стёкол по чертежу, мм' },
        handle: { type: 'string', enum: ['corner', 'push'] },
        soft_close: { type: 'boolean' },
      },
      required: ['product', 'width', 'height'],
    },
    readOnly: true,
    async run(a) {
      const w = mm(a.width, 'width'), h = mm(a.height, 'height')
      const qty = Math.max(1, Math.round(num(a.quantity) ?? 1))
      if (a.product === 'mirror') return retailMirror(a, w, h, qty)
      if (a.product === 'glass') return glassCost(a, w, h, qty)
      const d = await loadFactoryData(createServiceClient())
      if (a.product === 'loft') {
        const construction = a.construction === 'swing' || a.construction === 'sliding' ? a.construction : 'fixed'
        const pane = Array.isArray(a.pane_widths) ? (a.pane_widths as unknown[]).map(Number).filter(x => x > 0) : undefined
        const q = calcFactoryLoft({
          widthMm: w, heightMm: h, construction,
          doors: Math.max(0, Math.round(num(a.doors) ?? 0)),
          fixedParts: Math.max(construction === 'fixed' ? 1 : 0, Math.round(num(a.sections) ?? (pane?.length || 1))),
          rows: Math.max(1, Math.round(num(a.rows) ?? 1)),
          handle: a.handle === 'push' ? 'push' : 'corner',
          softClose: a.soft_close === true,
          paneWidthsMm: pane?.length ? pane : undefined,
        }, d)
        if (!q) throw new ToolInputError('Лофт не посчитан: проверь размеры')
        return shapeQuote(q, qty)
      }
      throw new ToolInputError('product: mirror, loft или glass')
    },
  },
]
