import { createClient } from '@supabase/supabase-js'
import { loadMirrorPricingData, mirrorCost } from './mirror/mirrorCost'
import { roundTen } from './deals/smetaHandoff'
import {
  calculateShower, SHOWER_MODELS, TIER_CONFIGS, HARDWARE_COLORS,
  type ShowerInputs, type ShowerModel,
} from './showerCalculator'
import { calculateLoft, type LoftInputs } from './loftCalculator'
import type { Material, Service, FinancialSettings } from './types'
import type { GlassMatrixRow } from './glassMatrix'
import {
  resolveShowerGlassCostPerM2, resolveShowerExpensesPercent,
  DEFAULT_SHOWER_GLASS, type GlassMatrixMap,
} from './pricing/showerInputs'
import { hardwareCostFromVisualizer } from './configurator/hardwareCost'
export type CalcType = 'mirror' | 'loft' | 'shower'

export type CalcOptions = {
  hasLighting?: boolean
  buttonType?: 'none' | 'sensor' | 'wave'
  hasSandblast?: boolean
  model?: string
  tier?: 'budget' | 'standard'
  hardwareColor?: string
  glassType?: string
  width2?: number
  sections?: number
  divisions?: number
  systemType?: 'fixed' | 'sliding' | 'swing'
  withMounting?: boolean
  shape?: 'rectangle' | 'circle' | 'oval'
  mirrorType?: 'silver' | 'crystal_vision'
  thicknessMm?: number
  hasSubstrate?: boolean
  substratePrice?: number
}

export type QuickCalcResult = {
  price: number
  finalPrice: number
  description: string
  margin: number
  serviceLines?: Array<{ name: string; total: number }>
  warnings?: string[]
}

function db() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
}

async function loadAll() {
  const supabase = db()
  const [{ data: mats }, { data: svcs }, { data: fins }, { data: gm }] = await Promise.all([
    supabase.from('materials').select('*').eq('active', true),
    supabase.from('services').select('*').eq('active', true),
    supabase.from('financial_settings').select('*'),
    supabase.from('glass_price_matrix').select('*').order('name'),
  ])
  return {
    materials:          (mats ?? []) as Material[],
    services:           (svcs ?? []) as Service[],
    settings:           (fins ?? []) as FinancialSettings[],
    glassMatrix:        (gm ?? []) as GlassMatrixRow[],
  }
}

function pickSettings(settings: FinancialSettings[], productType?: string): FinancialSettings | null {
  return (
    settings.find(s => s.product_type === productType) ??
    settings.find(s => s.tier === 'standard') ??
    settings[0] ??
    null
  )
}

// glass_price_matrix rows → { name: { t8, … } } (только продажные строки стекла) —
// та же форма, что грузит UI душевой; используется резолвером цены стекла.
function buildGlassMatrixMap(rows: GlassMatrixRow[]): GlassMatrixMap {
  const map: GlassMatrixMap = {}
  for (const r of rows) {
    if (r.price_type === 'sale' && r.category === 'glass') {
      map[r.name] = r as unknown as Record<string, number | null>
    }
  }
  return map
}

type ShowerModelRow = {
  code: string; title: string; description: string
  glass_count: number; dim_type: string; hardware_base: number; hardware_type: string
}

// Данные душевой из БД — те же источники, что и UI-калькулятор (детерминизм цены).
async function loadShowerExtra() {
  const supabase = db()
  const [{ data: os }, { data: sm }] = await Promise.all([
    supabase.from('owner_strategy').select('key,value'),
    supabase.from('shower_models').select('*').eq('active', true).order('sort_order'),
  ])
  const strat = (os ?? []) as { key: string; value: string }[]
  const num = (k: string, def: number) => {
    const v = strat.find(r => r.key === k)?.value
    const n = v != null ? Number(v) : NaN
    return Number.isFinite(n) ? n : def
  }
  const models = ((sm ?? []) as ShowerModelRow[]).map(r => ({
    id: r.code as ShowerModel['id'], label: r.title, desc: r.description,
    glassCount: r.glass_count, dimType: r.dim_type as ShowerModel['dimType'],
    hardwareBase: r.hardware_base, hardwareType: r.hardware_type as ShowerModel['hardwareType'],
  }))
  return {
    targetMargin: num('target_margin', 40),
    minMargin:    num('min_margin', 25),
    showerModels: models,
  }
}

export async function quickCalc(
  type: CalcType,
  width: number,
  height: number,
  options: CalcOptions = {},
): Promise<QuickCalcResult | null> {
  // см → мм: клиенты часто дают размеры в сантиметрах («95», «190»), а калькулятор
  // ждёт миллиметры. Любой размер изделия < 300 почти наверняка в см — домножаем на
  // 10 (иначе площадь получается в ~100× меньше и цена катастрофически занижается).
  if (width  > 0 && width  < 300) width  = Math.round(width  * 10)
  if (height > 0 && height < 300) height = Math.round(height * 10)
  if (options.width2 != null && options.width2 > 0 && options.width2 < 300) {
    options = { ...options, width2: Math.round(options.width2 * 10) }
  }

  if (type === 'mirror') {
    const svc = db()
    const [data, mounting, sand] = await Promise.all([
      loadMirrorPricingData(svc),
      options.withMounting ? svc.from('services').select('name,sale_price,cost_price')
        .eq('active', true).ilike('name', '%монтаж зеркала%').order('id').limit(1).maybeSingle().throwOnError() : null,
      options.hasSandblast ? svc.from('b2b_services').select('id,name,cost_price')
        .eq('active', true).eq('type', 'per_m2').ilike('name', '%пескостру%').order('id').throwOnError() : null,
    ])
    const rate = sand?.data.find(r => /трафарет|рисун|частичн/i.test(r.name) && Number(r.cost_price) > 0)
    const shape = options.shape === 'circle' || options.shape === 'oval' ? options.shape : 'rect'
    const materialName = options.mirrorType === 'crystal_vision' ? 'Осветлённое' : 'Серебро'
    const lit = options.hasLighting === true
    const { chain, quote } = mirrorCost(data, {
      width, height, shape, materialName, thickness: options.thicknessMm ?? 4,
      lightMode: lit ? 'aura' : 'none', sides: { top: true, bottom: true, left: true, right: true },
      control: options.buttonType ?? 'none', hasSubstrate: options.hasSubstrate, substratePrice: options.substratePrice,
      sandblast: options.hasSandblast ? { name: rate?.name, perM2: Number(rate?.cost_price) || 0 } : undefined,
    })
    if (!chain.retailTarget || !quote.glassCost) return null
    const warnings = [...quote.missing.map(m => m.label), ...chain.missing]
    const mounted = mounting?.data
    const serviceLines = mounted ? [{ name: mounted.name, total: Math.round(mounted.sale_price ?? mounted.cost_price) }] : []
    if (options.withMounting && !mounted) warnings.push('Монтаж зеркала: нет ставки в справочнике услуг')
    if (!lit && options.buttonType && options.buttonType !== 'none') warnings.push('Уточните управление: указана кнопка без подсветки')
    const finalPrice = roundTen(chain.retailTarget.total)
    const price = finalPrice + (serviceLines[0]?.total ?? 0)
    const description = [
      `Зеркало ${materialName}, ${options.thicknessMm ?? 4} мм, ${width}×${height} мм`,
      shape === 'circle' ? 'Круг' : shape === 'oval' ? 'Овал' : 'Прямоугольное',
      lit && 'Подсветка по периметру', lit && options.buttonType === 'wave' && 'Датчик взмаха',
      lit && options.buttonType === 'sensor' && 'Сенсорная кнопка', options.hasSandblast && 'Пескоструйный рисунок',
      (shape !== 'rect' || options.hasSubstrate) && 'Подложка', mounted?.name,
      `Стоимость: ${price.toLocaleString('ru-RU')} ₽`,
    ].filter(Boolean).join('\n')
    return { price, finalPrice, description, margin: chain.retailTargetPct, serviceLines, warnings }
  }

  const { materials, services, settings, glassMatrix } = await loadAll()

  if (type === 'shower') {
    // Детерминизм: те же источники, что и UI-калькулятор душевой (см. lib/pricing/showerInputs).
    // Иначе цена AI-менеджера (Иван) расходится с ценой живого менеджера.
    const shower = await loadShowerExtra()
    const tier = options.tier ?? 'standard'
    const tierCfg = TIER_CONFIGS.find(t => t.value === tier)!
    const modelId = options.model ?? 'M2'
    const model =
      shower.showerModels.find(m => m.id === modelId) ??
      SHOWER_MODELS.find(m => m.id === modelId) ??
      SHOWER_MODELS.find(m => m.id === 'M2')!
    const colorValue = options.hardwareColor ?? 'chrome'
    const colorCfg = HARDWARE_COLORS.find(c => c.value === colorValue) ?? HARDWARE_COLORS[0]

    const glassType = options.glassType ?? DEFAULT_SHOWER_GLASS
    const thickness = 8
    const glassMatrixMap = buildGlassMatrixMap(glassMatrix)
    const glassCostPerM2 = resolveShowerGlassCostPerM2(glassMatrixMap, glassType, thickness, materials)
    const expensesPercent = resolveShowerExpensesPercent(settings, tier)
    // Себестоимость фурнитуры — только из прайса визуализатора по составу комплекта.
    // Флэт hardware_base × коэффициент занижал до вдвое (М11 +99%, М1 +87%), поэтому
    // модель без комплекта не считаем вовсе: отсутствие цены честнее заниженной.
    const hw = await hardwareCostFromVisualizer({
      modelId: model.id, width, width2: options.width2 ?? width, height, thickness,
      hardwareColor: colorValue,
    })
    if (!hw) return null
    const hwWarnings = hw.complete ? [] : [
      `Фурнитура ${hw.modelCode}: в прайсе визуализатора нет цены — ${hw.missing.join('; ')}`,
    ]
    const customHardwareCost = hw.cost

    const inputs: ShowerInputs = {
      tier,
      model,
      width,
      width2: options.width2 ?? width,
      height,
      glassCostPerM2,
      glassName: glassType,
      thickness,
      hardwareColor: colorValue,
      hardwareColorMultiplier: colorCfg.multiplier,
      withMounting: Boolean(options.withMounting),
      withDelivery: false,
      floors: 0,
      discount: 0,
      partnerPercent: 0,
      margin: shower.targetMargin,
      expensesPercent,
      hwTierMultiplier: tierCfg.hwMultiplier,
      customHardwareCost,
      minMargin: shower.minMargin,
      standardMargin: shower.targetMargin,
    }
    const result = calculateShower(inputs, services)
    return {
      price: result.grandTotal, finalPrice: result.finalPrice, description: result.clientText,
      margin: result.margin, serviceLines: result.serviceLines,
      warnings: hwWarnings.length > 0 ? hwWarnings : undefined,
    }
  }

  if (type === 'loft') {
    const cfg = pickSettings(settings)
    if (!cfg) return null
    const glassMat = materials.find(m => m.category === 'стекло') ?? null

    const inputs: LoftInputs = {
      width,
      height,
      sections: options.sections ?? 1,
      divisions: options.divisions ?? 0,
      systemType: options.systemType ?? 'fixed',
      glassMaterial: glassMat,
      glassWastePct: 0,
      withTempering: true,
      withMirrorFilm: false,
      withPainting: false,
      hasInstallation: Boolean(options.withMounting),
      hasDelivery: false,
      hardware: [],
      hardwareQty: {},
      partnerPercent: 0,
      discount: 0,
      margin: cfg.default_margin ?? 40,
    }
    const result = calculateLoft(inputs, materials, services, cfg)
    if (!result) return null
    return { price: result.grandTotal, finalPrice: result.finalPrice, description: result.clientText, margin: result.margin, serviceLines: result.serviceLines }
  }

  return null
}
