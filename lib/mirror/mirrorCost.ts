import type { SupabaseClient } from '@supabase/supabase-js'
import { prepPricedMaterials } from '@/lib/b2bMaterialPricing'
import { calcItem, effectiveItemTotal, type B2BOrderItem } from '@/lib/b2bCalculator'
import { loadB2BRates, type B2BRates } from '@/lib/b2b/rates'
import { MGLASS_CLIENT_IDS } from '@/lib/b2bScope'
import { calcMirrorQuote, normalizeLightMode, type MirrorComponent, type MirrorLightMode, type MirrorLine, type MirrorMissing, type MirrorQuote, type MirrorQuoteInput } from '@/lib/mirror/mirrorQuote'
import { mirrorFinanceProductType } from '@/lib/mirror/mirrorFinance'
import { pickFinance, type Finance, type FinanceRow } from '@/lib/pricing/pickFinance'
import type { B2BMaterial } from '@/lib/types'

// Себестоимость зеркала «Расчёта» (маршрут З5) одной функцией: её зовут и
// /api/calc/mirror, и сборка цен «от» для сайта зеркал — цифра на сайте и у
// менеджера получается одним кодом на одних справочниках.
//  • само зеркало — B2B-калькулятор («почём для M-Glass»: прайс минус скидка M GLASS);
//  • подсветка и рамка — движок lib/mirror/mirrorQuote по справочникам;
//  • сборка и комплектующие — строки materials (решение владельца 08.12, «да» на решение 10).

const DEFAULT_MIRROR = 'Серебро'   // обычное зеркало; подставляется, если тип не выбран

export type MirrorPricingData = {
  mirrors: B2BMaterial[]
  mgDiscount: number
  comps: MirrorComponent[]
  frameRates: Record<string, number>
  fins: FinanceRow[]
  glassRates: { rates: B2BRates; missing: string[] }
  labor: LaborMaterial[]
}

export type LaborMaterial = { name: string; cost_price: number | string | null; active: boolean | null }

export async function loadMirrorPricingData(svc: SupabaseClient): Promise<MirrorPricingData> {
  const [{ data: mats }, { data: matrix }, { data: mgClient }, { data: comps }, { data: rates }, { data: fins }, glassRates, { data: labor }] = await Promise.all([
    svc.from('b2b_materials').select('*').eq('active', true),
    svc.from('glass_price_matrix').select('name,category,price_type,t4,t5,t6,t8,t10,waste_pct'),
    svc.from('b2b_clients').select('id,discount_percent').in('id', [...MGLASS_CLIENT_IDS]).maybeSingle(),
    svc.from('mirror_lighting_components')
      .select('id, component_type, name, voltage, power_per_meter, max_power, cost_price, unit, pack_length_m, sort_order')
      .eq('active', true),
    svc.from('mirror_frame_rates').select('key, value'),
    svc.from('financial_settings').select('tier, product_type, tax_percent, default_margin, min_margin'),
    loadB2BRates(svc),
    svc.from('materials').select('name, cost_price, active').in('name', Object.values(MIRROR_LABOR_NAMES)),
  ])
  // Зеркало ищем строго среди зеркал — под одним именем в справочнике живут
  // и стекло, и зеркало, и на 4/6 мм зеркальная строка стоит вчетверо дороже.
  const priced = prepPricedMaterials((mats ?? []) as B2BMaterial[], (matrix ?? []) as Array<Record<string, unknown>>)
  const frameRates: Record<string, number> = {}
  for (const r of (rates ?? []) as { key: string; value: number }[]) frameRates[r.key] = Number(r.value) || 0
  return {
    mirrors: priced.filter(m => m.category === 'зеркало'),
    mgDiscount: Number((mgClient as { discount_percent?: number } | null)?.discount_percent) || 0,
    comps: (comps ?? []) as MirrorComponent[],
    frameRates,
    fins: (fins ?? []) as FinanceRow[],
    glassRates,
    labor: (labor ?? []) as LaborMaterial[],
  }
}

// Работа сборки и комплектующие — строки materials по ТОЧНОМУ имени (подстрока
// «сборка зеркала» находит три строки: 1000, 1500 и 3000 ₽). Нет строки или их две —
// пропуск в missing, а не ноль: без сборки зеркало дешевле на 2 500–6 667 ₽.
export const MIRROR_LABOR_NAMES = {
  kit: 'Комплектующие зеркала',
  plain: 'Сборка зеркала',
  lit: 'Сборка зеркала с подсветкой',
} as const

export function mirrorLaborRows(materials: LaborMaterial[], lit: boolean, withAssembly = true) {
  const names: string[] = [MIRROR_LABOR_NAMES.kit]
  if (withAssembly) names.push(lit ? MIRROR_LABOR_NAMES.lit : MIRROR_LABOR_NAMES.plain)
  const rows: { label: string; cost: number }[] = []
  const missing: string[] = []
  for (const name of names) {
    const hit = materials.filter(m => m.active && m.name === name)
    const cost = Number(hit[0]?.cost_price)
    if (hit.length !== 1 || !(cost > 0)) missing.push(`${name}: ${hit.length === 0 ? 'нет строки' : hit.length > 1 ? `строк ${hit.length}` : 'нет цены'}`)
    else rows.push({ label: name, cost })
  }
  return { rows, cost: rows.reduce((s, r) => s + r.cost, 0), missing }
}

export type MirrorCostRequest = Partial<MirrorQuoteInput> & {
  width: number; height: number
  thickness?: number; materialName?: string; quantity?: number; lighting?: boolean
  lightMode?: MirrorLightMode
}

export type MirrorCost = {
  quote: MirrorQuote & {
    missing: (MirrorMissing | { role: string; label: string; reason: 'нет цены' })[]
    laborLines: MirrorLine[]
    laborCost: number
  }
  finance: Finance
  mirrorSource: string | null
  quantity: number
}

export function mirrorCost(data: MirrorPricingData, b: MirrorCostRequest): MirrorCost {
  const thickness = Number(b.thickness) || 4
  const qty = Math.max(1, Number(b.quantity) || 1)
  const wanted = b.materialName?.trim() || DEFAULT_MIRROR
  const mat =
    data.mirrors.find(m => m.name === wanted && Math.round(m.thickness) === thickness) ??
    data.mirrors.find(m => Math.round(m.thickness) === thickness) ??
    null

  let glassCost = 0
  const glassMissing: { role: string; label: string; reason: 'нет цены' }[] = []
  if (mat) {
    const item = calcItem(mat, Math.round(b.width), Math.round(b.height), qty, mat.waste_percent, false, [], false, null, [], false, 2, null, [], true, data.glassRates.rates)
    glassCost = effectiveItemTotal(item as B2BOrderItem, data.mgDiscount)
  } else {
    glassMissing.push({ role: 'mirror', label: `зеркало ${thickness} мм: нет в справочнике`, reason: 'нет цены' })
  }
  for (const label of data.glassRates.missing) glassMissing.push({ role: 'rates', label: `ставка «${label}»: нет в справочнике, взята заводская`, reason: 'нет цены' })

  // П-образный профиль садится только на 6 мм — это конструктив, а не пожелание.
  const frameConflict = b.frame === 'ushape' && thickness !== 6

  const lightMode = normalizeLightMode(b)
  // Маржа и налог по умолчанию — из financial_settings (не себестоимость, отдавать можно).
  const finance = pickFinance(data.fins, mirrorFinanceProductType(lightMode), 'standard')

  const quote = calcMirrorQuote({
    width: b.width, height: b.height,
    shape: b.shape ?? 'rect',
    lightMode,
    sides: b.sides ?? { top: true, bottom: false, left: false, right: false },
    voltage: b.voltage === 24 ? 24 : 12,
    control: b.control ?? 'none',
    frame: b.frame ?? 'none',
    glassCost,
  }, data.comps, data.frameRates)

  const missing: MirrorCost['quote']['missing'] = [...quote.missing, ...glassMissing]
  if (frameConflict) missing.push({ role: 'frame_ushape', label: 'П-профиль требует зеркало 6 мм', reason: 'нет позиции' })

  // Сборка — на каждое зеркало (зеркало тоже считается на qty штук). Если сборку уже
  // завели в справочнике подсветки (роль assembly), вторую из materials не берём.
  const engineAssembly = quote.lines.some(l => l.role === 'assembly')
  const labor = mirrorLaborRows(data.labor, lightMode !== 'none', !engineAssembly)
  const laborLines: MirrorLine[] = labor.rows.map(r => ({
    role: 'labor', label: r.label, qty, unit: 'шт', unitPrice: r.cost, total: Math.round(r.cost * qty),
  }))
  const laborCost = laborLines.reduce((s, l) => s + l.total, 0)
  for (const m of labor.missing) missing.push({ role: 'labor', label: m, reason: 'нет цены' })

  return {
    quote: {
      ...quote, laborLines, laborCost,
      directCost: Math.round(quote.hardwareCost + quote.glassCost + laborCost),
      missing, complete: missing.length === 0,
    },
    finance,
    mirrorSource: mat ? `${mat.name}, ${Math.round(mat.thickness)} мм` : null,
    quantity: qty,
  }
}
