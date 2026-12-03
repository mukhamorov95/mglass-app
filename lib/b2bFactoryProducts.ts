// Изделия производства в B2B-калькуляторе: зеркало с подсветкой и лофт по
// ЦЕНЕ ПРОИЗВОДСТВА (production stage финмодели V2): себестоимость цеха →
// продажная цена производства = cost / (1 − production_margin − production_tax).
// M-Glass покупает готовое изделие у производства и продаёт/монтирует сам.
// Reuse: calculateMirrorUnified (factory cost) + calcFinancialModel + calculateLoft.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Material, Service, FinancialSettings } from '@/lib/types'
import type { MirrorLightingComponent } from '@/lib/mirrorCalculator'
import { calculateMirrorUnified } from '@/lib/pricing/calculateMirrorUnified'
import { calcFinancialModel } from '@/lib/pricing/financialModel'
import { calcLoftFactory, type LoftRates, type LoftConstruction, type LoftHandle } from '@/lib/loftFactoryCalculator'
import { getMatrixPrice, getMatrixNames, getAvailableMm, type GlassMatrixRow } from '@/lib/glassMatrix'
import type { B2BOrderItem } from '@/lib/b2bCalculator'
import type { B2BService, MirrorFrame } from '@/lib/types'
import type { SupplierRow } from '@/lib/mirror/frameDecor'

export type PricingCfg = {
  productionTaxPercent: number
  productionMarginPercent: number
  factoryOverheadPercent: number
  scrapReservePercent: number
  packagingCostPerM2: number
  // Внутренняя (передаточная) надбавка цеха для продаж САМОМУ M-Glass:
  // себестоимость + uplift%. Полная производственная маржа — только внешним
  // B2B-клиентам, иначе розница задваивает маржу (double marginalization).
  transferUpliftPercent: number
}

const CFG_FALLBACK: PricingCfg = {
  productionTaxPercent: 12, productionMarginPercent: 40,
  factoryOverheadPercent: 20, scrapReservePercent: 5, packagingCostPerM2: 120,
  transferUpliftPercent: 10,
}

type RawComponent = {
  id: number; component_type: 'frame' | 'led_strip' | 'power_supply' | 'diffuser' | 'heating' | 'sensor'
  name: string; short_name: string | null; voltage: number | null; color_temp: number | null
  power_per_meter: number | null; max_power: number | null; cost_price: number; sale_price?: number | null; unit: string; active?: boolean
}

export type SandblastMode = 'none' | 'stencil' | 'full'
export type SandblastRate = { mode: Exclude<SandblastMode, 'none'>; name: string; costPerM2: number }

export type FactoryData = {
  retailMaterials: Material[]
  // Пескоструй заведён в справочнике услуг B2B двумя строками: по трафарету и
  // полное матирование. Расчёт зеркала берёт цену оттуда, а не из materials.
  sandblastRates: SandblastRate[]
  // Откуда взялись маржа и налог категории: строка конфига, финнастройки или
  // константы кода. Нужно, чтобы экран не выдавал код за справочник.
  cfgSource: { mirror: 'config' | 'financial_settings' | 'code'; loft: 'config' | 'financial_settings' | 'code' }
  retailServices: Service[]
  finSettings: FinancialSettings | null
  components: RawComponent[]
  matrix: GlassMatrixRow[]
  mirrorCfg: PricingCfg
  loftCfg: PricingCfg
  mirrorNames: string[]
  loftGlasses: Material[]
  loftRates: LoftRates
  frameRates: Record<string, number>   // ставки металлической рамы зеркала (mirror_frame_rates)
  // Обрамление (В5): рамки из «Рамок зеркал», строки прайса поставщика, к которым они
  // привязаны, и ставки минуты цеха для сборки рамки.
  decorFrames: (MirrorFrame & { supplier_row_id?: number | null })[]
  frameSupplierRows: SupplierRow[]
  minuteRates: { cost: number; sale: number } | null
}

function rowToCfg(r: Record<string, unknown> | null): PricingCfg {
  if (!r) return CFG_FALLBACK
  return {
    productionTaxPercent:    Number(r.production_tax_percent    ?? CFG_FALLBACK.productionTaxPercent),
    productionMarginPercent: Number(r.production_margin_percent ?? CFG_FALLBACK.productionMarginPercent),
    factoryOverheadPercent:  Number(r.factory_overhead_percent  ?? CFG_FALLBACK.factoryOverheadPercent),
    scrapReservePercent:     Number(r.scrap_reserve_percent     ?? CFG_FALLBACK.scrapReservePercent),
    packagingCostPerM2:      Number(r.packaging_cost_per_m2     ?? CFG_FALLBACK.packagingCostPerM2),
    transferUpliftPercent:   Number(r.transfer_uplift_percent   ?? CFG_FALLBACK.transferUpliftPercent),
  }
}

// Ленивая загрузка розничных справочников (нужна только при выборе изделия).
export async function loadFactoryData(sb: SupabaseClient): Promise<FactoryData> {
  const [mats, svcs, fins, comps, mx, cfgs, lrs, mfr, sandRows, frs, psr] = await Promise.all([
    sb.from('materials').select('*').eq('active', true),
    sb.from('services').select('*').eq('active', true),
    sb.from('financial_settings').select('*'),
    sb.from('mirror_lighting_components').select('*').eq('active', true),
    sb.from('glass_price_matrix').select('*'),
    sb.from('pricing_model_config_v2').select('*').in('product_category', ['mirror', 'loft']),
    sb.from('loft_rates').select('key, value'),
    sb.from('mirror_frame_rates').select('key, value'),   // ставки металлической рамы (таблица может ещё не быть — тогда data=null)
    sb.from('b2b_services').select('id, name, cost_price, type, active').ilike('name', '%пескостру%').eq('active', true),
    sb.from('mirror_frames').select('*').eq('active', true).order('sort_order').order('name'),
    sb.from('production_settings').select('*').eq('id', 1).maybeSingle(),
  ])
  const decorFrames = ((frs.data ?? []) as (MirrorFrame & { supplier_row_id?: number | null })[])
  const linked = [...new Set(decorFrames.map(f => f.supplier_row_id).filter((x): x is number => !!x))]
  const { data: supRows } = linked.length
    ? await sb.from('supplier_price_rows').select('id, supplier, article, name, color, unit, cost_price').in('id', linked)
    : { data: [] }
  const ps = psr.data as Record<string, number> | null
  const minuteRates = ps && Number(ps.worker_monthly_salary) > 0
    ? (() => {
        const cost = Number(ps.worker_monthly_salary) / ((Number(ps.working_days_per_month) || 22) * (Number(ps.working_hours_per_day) || 8) * 60)
        return { cost, sale: cost * (1 + (Number(ps.overhead_percent) || 0) / 100) * (1 + (Number(ps.default_margin_percent) || 0) / 100) }
      })()
    : null
  let retailMaterials = (mats.data ?? []) as Material[]
  const sandblastRates: SandblastRate[] = []
  for (const r of (sandRows.data ?? []) as { name: string; cost_price: number | null; type: string }[]) {
    if (r.type !== 'per_m2') continue
    const cost = Number(r.cost_price) || 0
    if (!(cost > 0)) continue
    // «по трафарету / рисунок / частичное» — трафарет, остальное считаем сплошным.
    const mode: SandblastRate['mode'] = /трафарет|рисун|частичн/i.test(r.name) ? 'stencil' : 'full'
    if (!sandblastRates.some(x => x.mode === mode)) sandblastRates.push({ mode, name: r.name, costPerM2: cost })
  }
  const finRows = (fins.data ?? []) as FinancialSettings[]
  const matrix = (mx.data ?? []) as GlassMatrixRow[]
  const cfgRows = (cfgs.data ?? []) as Record<string, unknown>[]
  // Конфиг категории. Если строки в pricing_model_config_v2 нет (у лофта её нет
  // до сих пор), маржу и налог берём из financial_settings — там владелец их и
  // задаёт: у лофта 50%, а зашитая в коде константа давала 40%. Остальные
  // величины остаются запасными из кода, и экран об этом говорит (cfgSource).
  const finFor = (pt: string) => finRows.find(r => (r as unknown as Record<string, unknown>).product_type === pt) ?? null
  const cfgFor = (cat: string) => {
    const row = cfgRows.find(r => r.product_category === cat && r.active !== false) ?? null
    const cfg = rowToCfg(row)
    if (row) return cfg
    const fin = finFor(cat) as unknown as Record<string, unknown> | null
    if (!fin) return cfg
    return {
      ...cfg,
      productionMarginPercent: Number(fin.default_margin ?? cfg.productionMarginPercent),
      productionTaxPercent:    Number(fin.tax_percent    ?? cfg.productionTaxPercent),
    }
  }
  const cfgSource = (cat: string): 'config' | 'financial_settings' | 'code' => {
    if (cfgRows.some(r => r.product_category === cat && r.active !== false)) return 'config'
    return finFor(cat) ? 'financial_settings' : 'code'
  }

  // Стекло для лофта: в розничном справочнике materials стекла нет — синтезируем из
  // glass_price_matrix (COST-строки, 4 мм), как это делает /calculator/loft.
  if (!retailMaterials.some(m => m.category === 'стекло')) {
    const costRows = matrix.filter(r => r.price_type === 'cost' && r.category === 'glass')
    const saleRows = matrix.filter(r => r.price_type === 'sale' && r.category === 'glass')
    const synth: Material[] = []
    costRows.forEach((row, ri) => {
      const c4 = Number((row as unknown as Record<string, unknown>).t4) || 0
      if (c4 > 0) {
        const saleRow = saleRows.find(r => r.name === row.name) as unknown as Record<string, unknown> | undefined
        synth.push({
          id: -(ri * 100 + 4), name: `Стекло ${row.name} 4 мм`, short_name: null,
          category: 'стекло', unit: 'м²', cost_price: c4,
          sale_price: saleRow ? (Number(saleRow.t4) || 0) : 0,
          has_vat: false, vat_rate: 0, active: true, in_stock: true,
          comment: null, image_url: null, created_at: '', updated_at: '',
        } as Material)
      }
    })
    retailMaterials = [...retailMaterials, ...synth]
  }

  return {
    retailMaterials,
    sandblastRates,
    cfgSource: { mirror: cfgSource('mirror'), loft: cfgSource('loft') },
    retailServices: (svcs.data ?? []) as Service[],
    finSettings: finRows.find(s => s.product_type === 'loft') ?? finRows.find(s => s.tier === 'standard') ?? finRows[0] ?? null,
    components: (comps.data ?? []) as RawComponent[],
    matrix,
    mirrorCfg: cfgFor('mirror'),
    loftCfg:   cfgFor('loft'),
    mirrorNames: getMatrixNames(matrix, 'cost', 'mirror'),
    loftGlasses: retailMaterials.filter(m => m.category === 'стекло'),
    loftRates: Object.fromEntries(((lrs.data ?? []) as { key: string; value: number }[]).map(r => [r.key, Number(r.value)])),
    frameRates: Object.fromEntries(((mfr.data ?? []) as { key: string; value: number }[]).map(r => [r.key, Number(r.value)])),
    decorFrames,
    frameSupplierRows: (supRows ?? []) as SupplierRow[],
    minuteRates,
  }
}

export function mirrorMms(data: FactoryData, name: string): number[] {
  return getAvailableMm(data.matrix, name, 'cost', 'mirror')
}

const toLC = (c: RawComponent): MirrorLightingComponent => ({
  id: c.id, name: c.name, cost_price: c.cost_price, unit: c.unit,
  voltage: c.voltage, color_temp: c.color_temp, power_per_meter: c.power_per_meter, max_power: c.max_power,
})

export type FactoryQuote = {
  label: string          // название позиции
  spec: string           // краткая комплектация для комментария
  // Габариты обязаны дойти до позиции заказа: без них изделие молча выпадает
  // из раскроя, загрузки станций и потребности в материале (везде проверка
  // «нет размеров — пропустить»), а в КП клиенту уходит «0 × 0».
  widthMm: number
  heightMm: number
  thicknessMm: number
  perimeterM: number
  areaPiece: number      // м² за штуку
  weightPerPiece: number // кг за штуку
  factoryCostPiece: number   // себестоимость производства за штуку
  prodPricePiece: number     // продажная цена производства за штуку (внешним B2B)
  transferPricePiece: number // внутренняя цена для M-Glass (cost + uplift), для быстрого расчёта
  marginPercent: number      // производственная маржа из конфига
  shape?: 'rect' | 'curved'  // криволинейный рез → станция «Криволинейка»
  costLines?: { name: string; qty: number; unit: string; price?: number; total: number }[] // состав себестоимости (для владельца)
  /** Д2 (docs/intake/INTAKE_ROUTE.md): выбрано в комплектации, но цены в справочнике
   *  нет — в себестоимость не попало. Молчать нельзя: занижение выглядит как цена. */
  missing?: string[]
}

// Опции комплектации для UI: ленты (температура/вольтаж) и профили из справочника
export const ledOptions = (d: FactoryData) =>
  d.components.filter(c => c.component_type === 'led_strip')
export const frameOptions = (d: FactoryData) =>
  d.components.filter(c => c.component_type === 'frame')
export const heaterOptions = (d: FactoryData) =>
  d.components.filter(c => c.component_type === 'heating')

// Зеркало с подсветкой: стандартная комплектация (профиль/лента/БП/рассеиватель — первые
// подходящие из справочника), себестоимость по COST-строке матрицы + factory overhead.
// Подсветка бывает не по всему периметру: только по вертикальным сторонам, только
// сверху-снизу, с одной стороны. Лента, профиль и рассеиватель кроятся по выбранным
// сторонам — иначе на «парящем» зеркале мы считаем вдвое больше материала, чем уйдёт.
export type LightSides = { top: boolean; bottom: boolean; left: boolean; right: boolean }

export const ALL_SIDES: LightSides = { top: true, bottom: true, left: true, right: true }

export function lightingLengthM(w: number, h: number, sides?: LightSides): number {
  const s = sides ?? ALL_SIDES
  const horiz = (s.top ? w : 0) + (s.bottom ? w : 0)
  const vert  = (s.left ? h : 0) + (s.right ? h : 0)
  return (horiz + vert) / 1000
}

export function calcFactoryMirror(
  p: {
    widthMm: number; heightMm: number; mirrorName: string; mirrorMm: number
    hasLighting: boolean; buttonType: 'none' | 'sensor' | 'wave'
    lightSides?: LightSides   // какие стороны подсвечены; не задано = весь периметр
    // Фацет и пескоструй — РАЗНЫЕ обработки, а не одна «декоративка».
    sandblast?: boolean          // пескоструй по зеркалу
    sandblastMode?: SandblastMode   // какой именно: по трафарету или сплошной
    facetTypeMm?: number | null  // фацет: ширина фаски, мм; null = без фацета
    facetCostPerM?: number       // себестоимость фацета, ₽/пог.м (из facet_prices)
    ledId?: number | null      // лента (температура) из справочника; null = авто
    frameId?: number | null    // каркас (профиль сзади); null = авто; при curved не применяется
    curved?: boolean           // криволинейное — станция «Криволинейка» + форма complex
    underlayCost?: number      // криволинейный каркас: подложка от подрядчика (ЦНЦ), ₽ себестоимость
    metalFrame?: boolean       // зеркало в металлической раме (сварной каркас) — ставки mirror_frame_rates
  },
  d: FactoryData,
): FactoryQuote | null {
  if (p.widthMm <= 0 || p.heightMm <= 0 || !p.mirrorName) return null
  const costRow = getMatrixPrice(d.matrix, p.mirrorName, p.mirrorMm as 4 | 5 | 6 | 8 | 10 | 12, 'cost', 'mirror')
  if (costRow == null || costRow <= 0) return null

  const stub = d.retailMaterials.find(m => m.category === 'зеркало') ?? null
  const led = (p.ledId ? d.components.find(c => c.component_type === 'led_strip' && c.id === p.ledId) : null)
    ?? d.components.find(c => c.component_type === 'led_strip' && c.voltage === 12) ?? null
  const voltage = (led?.voltage === 24 ? 24 : 12) as 12 | 24
  // Каркас: прямоугольное — алюминиевый профиль из справочника;
  // криволинейное — деревянная/ЦНЦ подложка от подрядчика (ввод стоимости), профиль не ставим.
  const frame = p.curved ? null
    : (p.frameId ? d.components.find(c => c.component_type === 'frame' && c.id === p.frameId) : null)
      ?? d.components.find(c => c.component_type === 'frame') ?? null
  const underlay = p.curved ? Math.max(0, p.underlayCost ?? 0) : 0
  // Мощность считаем от ДЛИНЫ ПОДСВЕТКИ, а не от периметра: иначе на зеркале
  // с подсветкой по двум сторонам подбирается блок вдвое мощнее и дороже нужного.
  const lightM = lightingLengthM(p.widthMm, p.heightMm, p.lightSides)
  // Вт/м берём у самой ленты. Запасных 10 Вт/м больше нет: с ними лента без
  // заполненной мощности подбирала блок питания по выдуманной цифре.
  const ledWattsPerM = Number(led?.power_per_meter) > 0 ? Number(led!.power_per_meter) : 0
  const needW = ledWattsPerM * lightM
  const psus = d.components.filter(c => c.component_type === 'power_supply' && c.voltage === voltage)
  const psu = psus.find(c => (c.max_power ?? 0) >= needW) ?? psus[psus.length - 1] ?? null
  const diffuser = d.components.find(c => c.component_type === 'diffuser') ?? null
  // Кнопка — строка справочника комплектующих подсветки. Датчик взмаха ищем по
  // названию: отдельного component_type под него нет, и пока владелец его не
  // завёл, расчёт обязан об этом сказать, а не считать кнопку в ноль.
  const buttonComponent = p.buttonType === 'none' ? null
    : (p.buttonType === 'wave'
        ? d.components.find(c => /взмах|бесконтакт/i.test(c.name) && (c.cost_price ?? 0) > 0)
        : d.components.find(c => c.component_type === 'sensor' && (c.cost_price ?? 0) > 0)
      ) ?? null

  const res = calculateMirrorUnified({
    width: p.widthMm, height: p.heightMm, shape: p.curved ? 'complex' : 'rectangle',
    mirrorMaterial: stub ? { ...stub, name: `${p.mirrorName} ${p.mirrorMm} мм` } : null,
    mirrorCostPriceCostRow: costRow,
    hasLighting: p.hasLighting, voltage, lightingLengthM: lightM,
    frame:       p.hasLighting ? (frame ? toLC(frame) : null) : null,
    ledStrip:    p.hasLighting ? (led ? toLC(led) : null) : null,
    powerSupply: p.hasLighting ? (psu ? toLC(psu) : null) : null,
    diffuser:    p.hasLighting ? (diffuser ? toLC(diffuser) : null) : null,
    buttonType: p.buttonType, buttonComponent: buttonComponent ? toLC(buttonComponent) : null,
    hasSandblast: !!p.sandblast,
    sandblastRate: p.sandblast
      ? (d.sandblastRates.find(r => r.mode === (p.sandblastMode === 'full' ? 'full' : 'stencil'))
         ?? d.sandblastRates[0] ?? null)
      : null,
    hasSubstrate: underlay > 0, substratePrice: underlay,
    hasFacet: p.facetTypeMm != null && p.facetTypeMm > 0,
    facetTypeMm: p.facetTypeMm ?? null,
    facetCostPerM: p.facetCostPerM ?? 0,
    hasInstallation: false, hasDelivery: false,
    partnerPercent: 0, discount: 0,
    margin: d.mirrorCfg.productionMarginPercent, standardMargin: d.mirrorCfg.productionMarginPercent,
    tax: d.mirrorCfg.productionTaxPercent, minMargin: 0,
    productionConfig: {
      factoryOverheadPercent: d.mirrorCfg.factoryOverheadPercent,
      scrapReservePercent:    d.mirrorCfg.scrapReservePercent,
      packagingCostPerM2:     d.mirrorCfg.packagingCostPerM2,
    },
  }, d.retailMaterials, d.retailServices)
  if (!res) return null

  // Металлическая рама: сварной каркас из холоднокатанного листа. v1 — плоские
  // ставки из mirror_frame_rates (владелец калибрует в /admin/mirror-frame-rates).
  // Ставки берём только из mirror_frame_rates (владелец калибрует их в
  // /admin/mirror-frame-rates). Запасных чисел в коде нет: пустая ставка — это
  // пробел справочника, и расчёт его называет.
  const missing: string[] = [...res.missing]
  const FR = d.frameRates ?? {}
  const fr = (k: string, what: string) => {
    const v = Number(FR[k])
    if (Number.isFinite(v) && v > 0) return v
    missing.push(`${what}: нет ставки в справочнике металлической рамы`)
    return 0
  }
  const frameLines = p.metalFrame ? [
    { name: 'Металл на раму (холоднокатанный лист)', qty: 1, unit: '₽', total: fr('metal', 'Металл на раму') },
    { name: 'Резка / раскрой полос',                 qty: 1, unit: '₽', total: fr('cutting', 'Резка полос') },
    { name: 'Сварка каркаса',                        qty: 1, unit: '₽', total: fr('welding', 'Сварка каркаса') },
    { name: 'Покраска порошковая (RAL)',             qty: 1, unit: '₽', total: fr('painting', 'Покраска порошковая') },
    { name: 'Сборка зеркала в раме',                 qty: 1, unit: '₽', total: fr('assembly', 'Сборка зеркала в раме') },
  ] : []
  if (p.hasLighting && ledWattsPerM === 0) {
    missing.push('Светодиодная лента: не заполнена мощность Вт/м — блок питания подобран наугад')
  }
  const frameCost = frameLines.reduce((s, l) => s + l.total, 0)
  const directCost = res.directCost + frameCost

  const fm = calcFinancialModel({
    directCost,
    marginPercent: d.mirrorCfg.productionMarginPercent,
    taxPercent: d.mirrorCfg.productionTaxPercent,
  })
  if (!fm) return null

  const tempLabel = led?.color_temp ? `${led.color_temp}K` : ''
  const specParts = [`${p.widthMm}×${p.heightMm} мм`]
  if (p.curved) specParts.push(`криволинейное${underlay > 0 ? ` · подложка подрядчика ${Math.round(underlay).toLocaleString('ru-RU')} ₽` : ''}`)
  if (p.hasLighting) {
    specParts.push(`лента: ${led?.short_name ?? led?.name ?? 'LED'}${tempLabel ? ` ${tempLabel}` : ''} ${voltage}V`)
    if (frame) specParts.push(`каркас: ${frame.short_name ?? frame.name}`)
    specParts.push(`БП ${psu?.short_name ?? psu?.name ?? ''}`.trim())
  }
  if (p.buttonType === 'sensor') specParts.push('сенсорная кнопка')
  if (p.buttonType === 'wave')   specParts.push('датчик взмаха')
  if (p.metalFrame) specParts.push('металлическая рама (сварной каркас, порошковая покраска)')

  const labelBase = p.metalFrame
    ? (p.hasLighting ? 'Зеркало с подсветкой в металлической раме' : 'Зеркало в металлической раме')
    : (p.hasLighting ? 'Зеркало с подсветкой' : 'Зеркало')

  return {
    label: `${labelBase} ${p.mirrorName} ${p.mirrorMm} мм`,
    spec: specParts.join(' · '),
    widthMm: p.widthMm,
    heightMm: p.heightMm,
    thicknessMm: p.mirrorMm,
    perimeterM: Math.round(2 * (p.widthMm + p.heightMm) / 1000 * 1000) / 1000,
    areaPiece: res.area,
    weightPerPiece: Math.round(res.area * p.mirrorMm * 2.5 * 10) / 10,
    factoryCostPiece: Math.round(directCost),
    prodPricePiece: Math.round(fm.basePrice),
    transferPricePiece: Math.round(directCost * (1 + d.mirrorCfg.transferUpliftPercent / 100)),
    marginPercent: d.mirrorCfg.productionMarginPercent,
    shape: p.curved ? 'curved' : 'rect',
    missing,
    costLines: [
      ...res.costLines.map(l => ({ name: l.name, qty: l.qty, unit: l.unit, price: l.price, total: Math.round(l.total) })),
      ...frameLines,
    ],
  }
}

// Лофт: честная модель по конструктиву цеха (loftFactoryCalculator, ставки из
// loft_rates), продажная цена производства по production-марже конфига (loft).
export function calcFactoryLoft(
  p: {
    widthMm: number; heightMm: number; construction: LoftConstruction
    doors: number; fixedParts: number; rows: number
    handle: LoftHandle; softClose: boolean
    glassId: number | null; tempering: boolean
    // Стекло опционально — цех продаёт и голый каркас (заказчик стеклит сам
    // либо стекло идёт отдельной позицией просчёта).
    withGlass?: boolean
    // Деталировка: ширины стёкол, стойки между секциями, отверстия из чертежа.
    paneWidthsMm?: number[]; mullions?: boolean
    bonkaPointsOverride?: number; anchorPointsOverride?: number
  },
  d: FactoryData,
): FactoryQuote | null {
  if (p.widthMm <= 0 || p.heightMm <= 0) return null
  const withGlass = p.withGlass !== false
  const glass = d.loftGlasses.find(m => m.id === p.glassId) ?? d.loftGlasses[0] ?? null
  // Без стекла справочник не нужен: считаем каркас. Со стеклом — без позиции считать нечего.
  if (withGlass && !glass) return null
  const temperSvc = d.retailServices.find(s => s.name.toLowerCase().includes('закалка'))

  const res = calcLoftFactory({
    widthMm: p.widthMm, heightMm: p.heightMm,
    construction: p.construction, doors: p.doors, fixedParts: p.fixedParts, rows: p.rows,
    handle: p.handle, softClose: p.softClose,
    paneWidthsMm: p.paneWidthsMm, mullions: p.mullions,
    bonkaPointsOverride: p.bonkaPointsOverride, anchorPointsOverride: p.anchorPointsOverride,
    glassCostPerM2: glass?.cost_price ?? 0, glassName: glass?.name ?? '',
    withGlass,
    tempering: p.tempering, temperingCostPerM2: temperSvc?.cost_price ?? 0,
  }, d.loftRates)
  if (!res) return null

  // Лофт итемизирует работы цеха построчно (сварка ₽/м², покраска ₽/печку,
  // расходники, остекление) — поэтому накладные и резерв брака из loftCfg к нему
  // НЕ применяются: они уже сидят в явных строках, иначе двойной счёт (в отличие
  // от зеркала, где модель грубее и overhead% — прокси незамоделированных работ).
  // Из конфига берём только упаковку: в конструктиве её нет, а расход реальный.
  const packagingCost = d.loftCfg.packagingCostPerM2 > 0
    ? Math.round(res.areaM2 * d.loftCfg.packagingCostPerM2)
    : 0
  const packagingLine = packagingCost > 0
    ? [{ name: `Упаковка ${d.loftCfg.packagingCostPerM2} ₽/м²`, qty: res.areaM2, unit: 'м²', total: packagingCost }]
    : []
  const directCost = res.totalCost + packagingCost

  const fm = calcFinancialModel({
    directCost,
    marginPercent: d.loftCfg.productionMarginPercent,
    taxPercent: d.loftCfg.productionTaxPercent,
  })
  if (!fm) return null

  const kind = p.construction !== 'fixed' && p.doors > 0 ? 'дверь' : 'перегородка'
  const frameNote = withGlass ? '' : ' (каркас)'
  return {
    label: `Лофт-${kind}${frameNote} ${p.widthMm}×${p.heightMm} мм`,
    spec: res.spec,
    widthMm: p.widthMm,
    heightMm: p.heightMm,
    // В справочнике материалов толщины нет отдельным полем — вынимаем из названия
    // («Осветлённое 8 мм»); не нашли — 0, габариты важнее и они уже проставлены.
    thicknessMm: withGlass ? Number(/(\d+)\s*мм/.exec(glass?.name ?? '')?.[1] ?? 0) : 0,
    perimeterM: Math.round(2 * (p.widthMm + p.heightMm) / 1000 * 1000) / 1000,
    areaPiece: res.areaM2,
    weightPerPiece: res.weightKg,
    factoryCostPiece: directCost,
    prodPricePiece: Math.round(fm.basePrice),
    transferPricePiece: Math.round(directCost * (1 + d.loftCfg.transferUpliftPercent / 100)),
    marginPercent: d.loftCfg.productionMarginPercent,
    // Д2: работа, которой нет ставки, не считается в ноль молча — просчёт её называет.
    missing: res.missing,
    costLines: [
      ...res.costLines.map(l => ({ name: l.name, qty: l.qty, unit: l.unit, price: l.price, total: l.total })),
      ...packagingLine,
    ],
  }
}

// Позиция просчёта из изделия производства. Цена позиции = продажная цена производства.
// НДС считаем как в остальном B2B (22% в цене). Себестоимость = factory cost.
// Про два «налога»: 12% в prodPrice (canonical Цена=Себест/(1−маржа−налог)) — это
// налог на прибыль производства, зашитый в цену; 22% ниже — сквозной НДС, вычленяемый
// из той же цены. Это РАЗНЫЕ налоги, не двойной счёт: показанная B2B-маржа ≈ 52%.
// extras — работы и комплектующие сверху цены изделия (вырезы, отверстия, подогрев): цена за
// штуку изделия из своих справочников; на число изделий умножается здесь.
export type FactoryExtras = {
  services: B2BService[]
  cutoutGroups?: { kind: 'outer' | 'inner'; cat: 1 | 2 | 3; n: number }[]
  holes?: { d: number; n: number }[]
}

export function factoryQuoteToItem(q: FactoryQuote, quantity: number, comment?: string, extras?: FactoryExtras): Omit<B2BOrderItem, 'localId'> {
  const qty = Math.max(1, quantity)
  const VAT = 22
  const services = (extras?.services ?? []).map(s => ({
    id: s.id, name: s.name, type: s.type, value: s.value,
    cost: Math.round(s.value * qty), costPrice: Math.round((s.cost_price ?? 0) * qty),
  }))
  const servicesCost = services.reduce((a, s) => a + s.cost, 0)
  const servicesCostPrice = services.reduce((a, s) => a + s.costPrice, 0)
  const baseSaleIncVat = q.prodPricePiece * qty
  const saleIncVat = baseSaleIncVat + servicesCost
  const saleExVat  = Math.round(saleIncVat * 100 / (100 + VAT))
  const costWithVat = q.factoryCostPiece * qty + servicesCostPrice
  const inputVat    = Math.round(costWithVat * VAT / (100 + VAT))
  const costExVat   = costWithVat - inputVat
  const totalAreaNet = Math.round(q.areaPiece * qty * 10000) / 10000
  return {
    materialId: 0, materialName: q.label, category: 'изделие',
    thickness: q.thicknessMm, width: q.widthMm, height: q.heightMm, quantity: qty, wastePercent: 0,
    hasTempering: false, hasFacet: false, facetTypeMm: null, shape: q.shape ?? 'rect',
    hasHoles: (extras?.holes?.length ?? 0) > 0, holes: extras?.holes ?? [],
    ...(extras?.cutoutGroups?.length ? {
      cutoutGroups: extras.cutoutGroups, hasCutouts: true,
      cutouts: extras.cutoutGroups.reduce((a, g) => a + g.n, 0),
    } : {}),
    services,
    areaPiece: q.areaPiece, totalAreaNet, totalAreaBilled: totalAreaNet,
    perimeterM: q.perimeterM,
    weightPerM2: q.areaPiece > 0 ? Math.round(q.weightPerPiece / q.areaPiece * 10) / 10 : 0,
    totalWeight: Math.round(q.weightPerPiece * qty * 10) / 10,
    costMaterial: q.factoryCostPiece * qty, costTempering: 0, costFacet: 0, costEdge: 0, costTransport: 0, costPackaging: 0,
    saleFacet: 0,
    costWithVat, inputVat, costExVat,
    pricePerM2: q.areaPiece > 0 ? Math.round(q.prodPricePiece / q.areaPiece) : 0,
    margin: saleExVat > 0 ? Math.round((1 - costExVat / saleExVat) * 100) : 0,
    vatRate: VAT, servicesCost,
    baseSaleExVat: Math.round(baseSaleIncVat * 100 / (100 + VAT)), saleExVat, outputVat: saleIncVat - saleExVat, saleIncVat,
    comment: [q.spec, comment].filter(Boolean).join(' · ') || undefined,
    // Состав себестоимости сохраняем в позицию: по нему видно комплектующие
    // изделия в экономике заказа, а не одну строку «Материал».
    bom: (q.costLines ?? []).map(l => ({
      name: l.name, unit: l.unit,
      qty: Math.round(l.qty * qty * 1000) / 1000,
      price: l.price, total: Math.round(l.total * qty),
    })),
  }
}
