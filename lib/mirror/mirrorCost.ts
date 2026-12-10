import type { SupabaseClient } from '@supabase/supabase-js'
import { loadB2BRates, type B2BRates } from '@/lib/b2b/rates'
import { MGLASS_CLIENT_IDS } from '@/lib/b2bScope'
import { calcMirrorQuote, mirrorGeometry, normalizeLightMode, type MirrorComponent, type MirrorLightMode, type MirrorLine, type MirrorMissing, type MirrorQuote, type MirrorQuoteInput } from '@/lib/mirror/mirrorQuote'
import { mirrorFinanceProductType } from '@/lib/mirror/mirrorFinance'
import { mirrorChain, type MirrorChain } from '@/lib/mirror/mirrorChain'
import { pickFinance, type Finance, type FinanceRow } from '@/lib/pricing/pickFinance'
import { smetaRatesFromRows, type CostLine, type SmetaRateRow, type SmetaRates } from '@/lib/smeta'

// Себестоимость зеркала «Расчёта» одной функцией: её зовут /api/calc/mirror и сборка
// цен «от» для сайта зеркал — цифра на сайте и у менеджера получается одним кодом.
//
// Честная себестоимость (владелец 09.12.2026) — только то, что покупаем под заказ:
//   • зеркало — по ЗАКУПКЕ (glass_price_matrix, строка cost), а не по B2B-прайсу;
//     прямоугольник + отход из матрицы, круг и овал — по описанному прямоугольнику
//     без второго отхода (обрезки и есть отход);
//   • подсветка, каркас, рама — справочники mirror_lighting_components и mirror_frame_rates;
//   • круг и овал — подложка (Иван, от размера, не меньше substrate_min) и надбавка за форму;
//   • комплектующие, расходники подсветки — строки materials; упаковка — ставка B2B ₽/м².
// Сборщик, кромка, резка и сварка — цех на окладе: строки видны, но в себестоимость заказа
// не входят (поле own). Цена из себестоимости — lib/mirror/mirrorChain: ООО → ИП → розница.

const DEFAULT_MIRROR = 'Серебро'   // обычное зеркало; подставляется, если тип не выбран

export type MirrorGlassRow = { name: string; t4: number | null; t5: number | null; t6: number | null; waste_pct: number | null }

export type MirrorPricingData = {
  glass: MirrorGlassRow[]           // закупка зеркала, ₽/м² по толщинам
  mgDiscount: number
  comps: MirrorComponent[]
  frameRates: Record<string, number>
  fins: FinanceRow[]
  glassRates: { rates: B2BRates; missing: string[] }
  labor: LaborMaterial[]
  smeta: { ooo: SmetaRates; ip: SmetaRates; missing: string[] }
}

export type LaborMaterial = { name: string; cost_price: number | string | null; active: boolean | null }

export async function loadMirrorPricingData(svc: SupabaseClient): Promise<MirrorPricingData> {
  const [{ data: matrix }, { data: mgClient }, { data: comps }, { data: rates }, { data: fins }, glassRates, { data: labor }, { data: smeta, error: smetaErr }] = await Promise.all([
    svc.from('glass_price_matrix').select('name,t4,t5,t6,waste_pct').eq('category', 'mirror').eq('price_type', 'cost'),
    svc.from('b2b_clients').select('id,discount_percent').in('id', [...MGLASS_CLIENT_IDS]).maybeSingle(),
    svc.from('mirror_lighting_components')
      .select('id, component_type, name, voltage, power_per_meter, max_power, cost_price, unit, pack_length_m, sort_order')
      .eq('active', true),
    svc.from('mirror_frame_rates').select('key, value'),
    svc.from('financial_settings').select('tier, product_type, tax_percent, default_margin, min_margin'),
    loadB2BRates(svc),
    svc.from('materials').select('name, cost_price, active').in('name', Object.values(MIRROR_LABOR_NAMES)),
    svc.from('smeta_rates').select('entity, key, value, updated_at'),
  ])
  const frameRates: Record<string, number> = {}
  for (const r of (rates ?? []) as { key: string; value: number }[]) frameRates[r.key] = Number(r.value) || 0
  const rows = smetaErr ? null : (smeta ?? []) as SmetaRateRow[]
  const ooo = smetaRatesFromRows('ooo', rows), ip = smetaRatesFromRows('ip', rows)
  return {
    glass: (matrix ?? []) as MirrorGlassRow[],
    mgDiscount: Number((mgClient as { discount_percent?: number } | null)?.discount_percent) || 0,
    comps: (comps ?? []) as MirrorComponent[],
    frameRates,
    fins: (fins ?? []) as FinanceRow[],
    glassRates,
    labor: (labor ?? []) as LaborMaterial[],
    smeta: { ooo: ooo.rates, ip: ip.rates, missing: [...ooo.missing.map(k => `ООО: ${k}`), ...ip.missing.map(k => `ИП: ${k}`)] },
  }
}

// Строки materials по ТОЧНОМУ имени (подстрока «сборка зеркала» находит три строки).
export const MIRROR_LABOR_NAMES = {
  kit: 'Комплектующие зеркала',
  consumables: 'Расходники подсветки',
  plain: 'Сборка зеркала',
  lit: 'Сборка зеркала с подсветкой',
} as const

function materialRow(materials: LaborMaterial[], name: string): { cost: number | null; problem: string | null } {
  const hit = materials.filter(m => m.active && m.name === name)
  const cost = Number(hit[0]?.cost_price)
  if (hit.length !== 1 || !(cost > 0)) return { cost: null, problem: `${name}: ${hit.length === 0 ? 'нет строки' : hit.length > 1 ? `строк ${hit.length}` : 'нет цены'}` }
  return { cost, problem: null }
}

// Комплектующие (всегда) и расходники подсветки (с подсветкой) — закупка на каждое зеркало.
// Сборка — для справки: сборщик на окладе, строка own.
export function mirrorLaborRows(materials: LaborMaterial[], lit: boolean) {
  const rows: { label: string; cost: number; own: boolean }[] = []
  const missing: string[] = []
  const need: [string, boolean][] = [[MIRROR_LABOR_NAMES.kit, false]]
  if (lit) need.push([MIRROR_LABOR_NAMES.consumables, false])
  for (const [name, own] of need) {
    const r = materialRow(materials, name)
    if (r.problem) missing.push(r.problem)
    else rows.push({ label: name, cost: r.cost as number, own })
  }
  const asm = materialRow(materials, lit ? MIRROR_LABOR_NAMES.lit : MIRROR_LABOR_NAMES.plain)
  if (asm.cost) rows.push({ label: lit ? MIRROR_LABOR_NAMES.lit : MIRROR_LABOR_NAMES.plain, cost: asm.cost, own: true })
  return { rows, cost: rows.filter(r => !r.own).reduce((s, r) => s + r.cost, 0), missing }
}

export type MirrorCostRequest = Partial<MirrorQuoteInput> & {
  width: number; height: number
  thickness?: number; materialName?: string; quantity?: number; lighting?: boolean
  lightMode?: MirrorLightMode
  hasSubstrate?: boolean
  sandblast?: { name?: string; perM2: number }
  substratePrice?: number       // подложка Ивана за штуку, если он посчитал дороже минимума
  retailMarginPct?: number      // цель маржи ИП, %; по умолчанию — справочник сметчика
  partnerKnown?: boolean
  price?: number | null         // розничный чек за все штуки — посчитать маржу при нём
}

type Missing = MirrorMissing | { role: string; label: string; reason: 'нет цены' }

export type MirrorCost = {
  quote: MirrorQuote & {
    missing: Missing[]
    laborLines: MirrorLine[]
    laborCost: number
  }
  chain: MirrorChain
  // Металлическая рама — отдельная позиция КП (владелец 09.12.2026): зеркало и рама
  // со своей ценой каждая. Сумма частей равна chain — формула цены линейна по себестоимости.
  parts: { mirror: MirrorChain; frame: MirrorChain } | null
  finance: Finance
  mirrorSource: string | null
  quantity: number
}

const thicknessKey = (t: number) => (`t${t}` as 't4' | 't5' | 't6')

export function mirrorCost(data: MirrorPricingData, b: MirrorCostRequest): MirrorCost {
  const thickness = Number(b.thickness) || 4
  const qty = Math.max(1, Math.floor(Number(b.quantity) || 1))
  const wanted = b.materialName?.trim() || DEFAULT_MIRROR
  const shape = b.shape ?? 'rect'
  const round = shape !== 'rect'
  const missing: Missing[] = []
  const extra: MirrorLine[] = []
  const push = (role: string, label: string, q: number, unit: string, unitPrice: number, note?: string, own?: boolean) => {
    if (!(q > 0) || !(unitPrice > 0)) return
    extra.push({ role, label, qty: q, unit, unitPrice, total: Math.round(q * unitPrice), note, ...(own ? { own } : {}) })
  }

  // Зеркало по закупке. Круг и овал вырезаются из прямоугольника W×H — его и покупаем.
  const row = data.glass.find(g => g.name === wanted) ?? null
  const pricePerM2 = row ? Number(row[thicknessKey(thickness)]) || 0 : 0
  const boxM2 = Math.round(b.width * b.height / 10_000) / 100
  const wastePct = round ? 0 : Number(row?.waste_pct) || 0
  const billM2 = Math.round(boxM2 * (1 + wastePct / 100) * qty * 1000) / 1000
  let glassCost = 0
  if (pricePerM2 > 0) {
    glassCost = Math.round(billM2 * pricePerM2)
  } else {
    missing.push({ role: 'mirror', label: `зеркало «${wanted}» ${thickness} мм: нет закупочной цены`, reason: 'нет цены' })
  }

  const frameConflict = b.frame === 'ushape' && thickness !== 6
  const lightMode = normalizeLightMode(b)
  const lit = lightMode !== 'none'
  const finance = pickFinance(data.fins, mirrorFinanceProductType(lightMode), 'standard')

  const quote = calcMirrorQuote({
    width: b.width, height: b.height,
    shape,
    lightMode,
    sides: b.sides ?? { top: true, bottom: false, left: false, right: false },
    voltage: b.voltage === 24 ? 24 : 12,
    heating: b.heating, kelvin: b.kelvin,
    control: b.control ?? 'none',
    frame: b.frame ?? 'none',
    glassCost,
    quantity: qty,
  }, data.comps, data.frameRates)
  missing.push(...quote.missing)
  if (frameConflict) missing.push({ role: 'frame_ushape', label: 'П-профиль требует зеркало 6 мм', reason: 'нет позиции' })

  // Круг и овал: подложка и надбавка за криволинейный рез.
  if (round || b.hasSubstrate) {
    const min = data.frameRates.substrate_min ?? 0
    const sub = Math.max(min, Number(b.substratePrice) || 0)
    if (sub > 0) push('substrate', 'Подложка', qty, 'шт', sub, Number(b.substratePrice) > min ? 'цена Ивана' : `минимум ${min} ₽; большая — дороже`)
    else missing.push({ role: 'substrate', label: 'Подложка', reason: 'нет цены' })
  }
  if (round) {
    const form = data.frameRates.shape_complex ?? 0
    if (form > 0) push('shape', 'Сложная форма', qty, 'шт', form)
    else missing.push({ role: 'shape', label: 'Надбавка за сложную форму', reason: 'нет цены' })
  }

  // Зеркало в металлической раме: подгонка зеркала под раму (владелец 09.12.2026) —
  // 250 ₽ прямоугольное, 500 ₽ криволинейное; у кривого сверху остаётся надбавка за форму.
  if (b.frame === 'metal') {
    const key = round ? 'fit_curved' : 'fit_rect'
    const fit = data.frameRates[key] ?? 0
    if (fit > 0) push('fit', 'Подгонка зеркала под раму', qty, 'шт', fit, round ? 'криволинейное' : 'прямоугольное')
    else missing.push({ role: 'fit', label: 'Подгонка зеркала под раму', reason: 'нет цены' })
  }

  if (b.sandblast) {
    if (b.sandblast.perM2 > 0) push('sandblast', b.sandblast.name || 'Пескоструй', b.width * b.height * qty / 1e6, 'м²', b.sandblast.perM2)
    else missing.push({ role: 'sandblast', label: 'Пескоструй по трафарету: нет ставки', reason: 'нет цены' })
  }
  const labor = mirrorLaborRows(data.labor, lit)
  for (const r of labor.rows) push('labor', r.label, qty, 'шт', r.cost, r.own ? 'оклад, не в себестоимости' : undefined, r.own)
  for (const m of labor.missing) missing.push({ role: 'labor', label: m, reason: 'нет цены' })

  const { rates } = data.glassRates
  push('packaging', 'Упаковка', Math.round(boxM2 * qty * 1000) / 1000, 'м²', rates.packagingPerM2)
  const { perimeterM } = mirrorGeometry(b.width, b.height, shape)
  push('edge', 'Кромка', Math.round(perimeterM * qty * 100) / 100, 'м.п.', rates.edgePerM, 'своя операция цеха, не в себестоимости', true)
  for (const label of data.glassRates.missing) missing.push({ role: 'rates', label: `ставка «${label}»: нет в справочнике, взята заводская`, reason: 'нет цены' })

  const laborCost = extra.filter(l => !l.own).reduce((s, l) => s + l.total, 0)

  // Строки для цепочки: входной НДС у ООО — по стеклу и упаковке (поставщики на НДС);
  // подсветку, металл и подложку берём без вычета, пока не проверено, платят ли поставщики НДС.
  const glassLine: CostLine[] = glassCost > 0
    ? [{ key: 'mirror', label: `Зеркало ${wanted} ${thickness} мм`, amount: glassCost, inputVat: true, how: `${billM2} м² × ${pricePerM2} ₽` }]
    : []
  const chainLines: CostLine[] = [
    ...glassLine,
    ...[...quote.lines, ...extra].map(l => ({
      key: l.role, label: l.label, amount: l.total, own: l.own, inputVat: l.role === 'packaging',
      how: `${l.qty} ${l.unit} × ${l.unitPrice} ₽`,
    })),
  ]
  const chainOf = (lines: CostLine[], price?: number | null) => mirrorChain({
    lines, quantity: qty, ooo: data.smeta.ooo, ip: data.smeta.ip,
    mgDiscountPct: data.mgDiscount, retailTargetPct: b.retailMarginPct, partnerKnown: b.partnerKnown, price,
  })
  const chain = chainOf(chainLines, b.price)
  const isFrame = (l: CostLine) => l.key === 'frame_metal'
  const parts = b.frame === 'metal' && chainLines.some(l => isFrame(l) && !l.own)
    ? { mirror: chainOf(chainLines.filter(l => !isFrame(l))), frame: chainOf(chainLines.filter(isFrame)) }
    : null
  for (const k of data.smeta.missing) missing.push({ role: 'rates', label: `ставка сметчика ${k}: взята заводская`, reason: 'нет цены' })

  return {
    quote: {
      ...quote, glassCost, laborLines: extra, laborCost,
      directCost: Math.round(quote.hardwareCost + glassCost + laborCost),
      missing, complete: missing.length === 0,
    },
    chain,
    parts,
    finance,
    mirrorSource: row ? `${row.name}, ${thickness} мм — закупка ${pricePerM2} ₽/м²${wastePct ? ` + отход ${wastePct}%` : round ? ', по описанному прямоугольнику' : ''}` : null,
    quantity: qty,
  }
}
