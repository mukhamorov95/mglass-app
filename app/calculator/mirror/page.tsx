'use client'

import { useEffect, useState, useMemo } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase-browser'
import { Material, Service, FinancialSettings, PartnerType, MirrorFrame, calcFrameCost, FRAME_COLORS } from '@/lib/types'
import { ProductionSettings, DEFAULT_PRODUCTION_SETTINGS } from '@/lib/calcServiceCost'
import PricingBlock from '@/components/PricingBlock'
import {
  calculateMirror, MirrorInputs, MirrorShape, MirrorResult,
  MirrorLightingComponent,
} from '@/lib/mirrorCalculator'
import { calculateMirrorUnified } from '@/lib/pricing/calculateMirrorUnified'
import {
  calculateMirrorTwoStagePricing,
  type TwoStagePricingResult,
} from '@/lib/pricing/calculateMirrorTwoStagePricing'
import type { FacetPrice } from '@/lib/b2bCalculator'
import { saveCalculation, updateCalculation } from '@/lib/saveCalculation'
import { useCart } from '@/lib/CartContext'
import CartSection from '@/components/CartSection'
import ProductVisualization from '@/components/ProductVisualization'
import { useOwnerStrategy } from '@/lib/useOwnerStrategy'
import {
  loadGlassMatrix, loadWasteModifiers, getMatrixPrice, getWastePct,
  getMatrixNames, getAvailableMm, getShapeModifier,
  GlassMatrixRow, WasteModifier, MatrixMm,
} from '@/lib/glassMatrix'

type RawComponent = {
  id: number
  // Кнопки и датчики живут в этом же справочнике (component_type = 'sensor'),
  // а подогрев — 'heating'. Раньше тип перечислял только подсветку, и строки
  // кнопок в выборку не попадали вовсе.
  component_type: 'frame' | 'led_strip' | 'power_supply' | 'diffuser' | 'sensor' | 'button' | 'heating' | 'dimmer' | 'connector' | 'wire'
  name: string
  short_name: string | null
  description: string | null
  voltage: number | null
  color_temp: number | null
  power_per_meter: number | null
  max_power: number | null
  cost_price: number
  sale_price: number | null
  unit: string
  active: boolean
  sort_order: number
}

function fmt(n: number) { return n.toLocaleString('ru-RU') + ' ₽' }
function dn(c: { name: string; short_name?: string | null }): string {
  return c.short_name?.trim() || c.name
}

function toLC(c: RawComponent): MirrorLightingComponent {
  return {
    id: c.id, name: c.name, cost_price: c.cost_price, unit: c.unit,
    voltage: c.voltage, color_temp: c.color_temp, power_per_meter: c.power_per_meter, max_power: c.max_power,
  }
}

// ── Two-stage pricing preview — Factory Cost → B2B → B2C ──────────────────
// Read-only preview. КП/заказы продолжают сохраняться по live-цене (result.grandTotal).
//
// Источник конфига:
//   - первичный — public.pricing_model_config_v2 (категория 'mirror', active=true)
//   - fallback  — константа ниже; используется только если загрузка из БД упала
//                 или строка отсутствует. UI показывает баннер "fallback".
type PricingV2Config = {
  productionTaxPercent:    number
  productionMarginPercent: number
  b2cTaxPercent:           number
  b2cMarginPercent:        number
  factoryOverheadPercent:  number
  scrapReservePercent:     number
  packagingCostPerM2:      number
}

const PRICING_V2_FALLBACK: PricingV2Config = {
  productionTaxPercent:    12,
  productionMarginPercent: 40,
  b2cTaxPercent:           12,
  b2cMarginPercent:        40,
  factoryOverheadPercent:  20,
  scrapReservePercent:     5,
  packagingCostPerM2:      120,
}

type TwoStagePreviewState =
  | { available: false; reason: string }
  | { available: true;  pricing: TwoStagePricingResult; config: PricingV2Config; isFallback: boolean }

// ── Sub-components ─────────────────────────────────────────────────────────────

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] font-semibold text-[#a8a8a3] uppercase tracking-[0.09em] mb-3">{children}</p>
  )
}

function Divider() {
  return <div className="h-px bg-[#f0f0ee] -mx-4" />
}

function CheckBox({ value, onClick }: { value: boolean; onClick: () => void }) {
  return (
    <div onClick={onClick}
      className={`w-4 h-4 rounded border-2 flex items-center justify-center flex-shrink-0 cursor-pointer transition-all
        ${value ? 'bg-[#111110] border-[#111110]' : 'border-[#d0d0cc] hover:border-[#9a9a95]'}`}>
      {value && (
        <svg className="w-2.5 h-2.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
        </svg>
      )}
    </div>
  )
}

function OptionRow({ label, desc, value, onClick }: {
  label: string; desc?: string; value: boolean; onClick: () => void
}) {
  return (
    <div className="flex items-center justify-between cursor-pointer group py-0.5" onClick={onClick}>
      <div className="flex items-center gap-2.5">
        <CheckBox value={value} onClick={onClick} />
        <span className="text-xs text-[#2a2a28] group-hover:text-[#111110] transition-colors">{label}</span>
      </div>
      {desc && <span className="text-[11px] text-[#9a9a95] font-mono">{desc}</span>}
    </div>
  )
}

function PriceLine({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className="flex justify-between items-baseline">
      <span className={`text-xs ${accent ?? 'text-[#6b6b66]'}`}>{label}</span>
      <span className={`text-xs font-mono ${accent ?? 'text-[#4b4b47]'}`}>{value}</span>
    </div>
  )
}

function LightingAccordion({ label, isOpen, onToggle, summary, badge, children }: {
  label: string
  isOpen: boolean
  onToggle: () => void
  summary: string
  badge?: string
  children: React.ReactNode
}) {
  return (
    <div>
      <button onClick={onToggle}
        className="w-full flex items-center justify-between py-2 text-left group transition-colors">
        <span className="text-xs font-medium text-[#4b4b47] group-hover:text-[#111110]">{label}</span>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-[#9a9a95] max-w-[140px] truncate">{summary}</span>
          {badge && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#f0f0ee] text-[#9a9a95] font-mono">{badge}</span>
          )}
          <svg className={`w-3 h-3 text-[#c4c4be] transition-transform flex-shrink-0 ${isOpen ? 'rotate-180' : ''}`}
            fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </button>
      {isOpen && (
        <div className="pb-2">
          {children}
        </div>
      )}
    </div>
  )
}

// ── Main page ──────────────────────────────────────────────────────────────────

export default function MirrorCalculatorPage() {
  const [materials, setMaterials]     = useState<Material[]>([])
  const [services, setServices]       = useState<Service[]>([])
  const [partners, setPartners]       = useState<PartnerType[]>([])
  const [settings, setSettings]       = useState<FinancialSettings | null>(null)
  const [matrix, setMatrix]           = useState<GlassMatrixRow[]>([])
  const [modifiers, setModifiers]     = useState<WasteModifier[]>([])
  const [components, setComponents]   = useState<RawComponent[]>([])
  const [sandblastRate, setSandblastRate] = useState<{ name: string; costPerM2: number } | null>(null)
  const [mirrorFrames, setMirrorFrames] = useState<MirrorFrame[]>([])
  const [prodSettings, setProdSettings] = useState<ProductionSettings>(DEFAULT_PRODUCTION_SETTINGS)
  const [pricingConfig, setPricingConfig] = useState<PricingV2Config | null>(null)
  const [loading, setLoading]         = useState(true)

  const [role, setRole]               = useState<string | null>(null)
  const [copied, setCopied]           = useState(false)
  const [isPriceBreakdownOpen, setIsPriceBreakdownOpen] = useState(false)
  const [pricingConfigInactive, setPricingConfigInactive] = useState(false)
  const [saving, setSaving]           = useState(false)
  const [savedId, setSavedId]         = useState<number | null>(null)
  const [addedToCart, setAddedToCart] = useState(false)
  const [clientName, setClientName]   = useState('')
  const [clientPhone, setClientPhone] = useState('')
  // Edit mode: set when opened via "Пересчитать по актуальным ценам"
  // Saves as a NEW calculation (parent_calc_id = editCalcId) — original is never overwritten
  const [editCalcId, setEditCalcId]               = useState<number | null>(null)
  const [editOrderGroupId, setEditOrderGroupId]   = useState<string | null>(null)
  const [editCalcOldPrice, setEditCalcOldPrice]   = useState<number | null>(null)
  const { addItem } = useCart()
  const { strategy } = useOwnerStrategy()

  // Accordion state for lighting sub-sections
  const [lightOpen, setLightOpen] = useState<Set<string>>(new Set(['led']))
  function toggleLight(k: string) {
    setLightOpen(prev => { const n = new Set(prev); n.has(k) ? n.delete(k) : n.add(k); return n })
  }

  // Dimensions
  const [width, setWidth]   = useState('1000')
  const [height, setHeight] = useState('1000')

  // Mirror
  const [mirrorName, setMirrorName] = useState<string>('')
  const [mirrorMm, setMirrorMm]     = useState<MatrixMm>(4)
  const [shape, setShape]           = useState<MirrorShape>('rectangle')

  // Lighting
  const [hasLighting, setHasLighting]   = useState(true)
  const [voltage, setVoltage]           = useState<12 | 24>(12)
  const [frameId, setFrameId]           = useState<number | null>(null)
  const [ledStripId, setLedStripId]     = useState<number | null>(null)
  const [psuId, setPsuId]               = useState<number | null>(null)
  const [diffuserId, setDiffuserId]     = useState<number | null>(null)
  const [buttonType, setButtonType]     = useState<'none' | 'sensor' | 'wave'>('none')

  // Decorative frame
  const [hasFrame, setHasFrame]         = useState(false)
  const [mirrorFrameId, setMirrorFrameId] = useState<number | null>(null)

  // Options
  const [hasSandblast, setHasSandblast]     = useState(false)
  const [hasSubstrate, setHasSubstrate]     = useState(false)
  const [substratePrice, setSubstratePrice] = useState('2000')
  const [hasFacet, setHasFacet]             = useState(false)
  const [facetTypeMm, setFacetTypeMm]       = useState<number>(10)
  const [facetPrices, setFacetPrices]       = useState<FacetPrice[]>([])

  // Services
  const [hasInstallation, setHasInstallation] = useState(false)
  const [hasDelivery, setHasDelivery]         = useState(false)
  const [kmFromMkad, setKmFromMkad]           = useState('')
  const [deliveryBase, setDeliveryBase]       = useState(2000)
  const [deliveryPerKm, setDeliveryPerKm]     = useState(50)

  // Commercial
  const [partnerId, setPartnerId] = useState<number | null>(null)
  const [discount, setDiscount]   = useState('0')
  const [margin, setMargin]       = useState('40')

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setMargin(String(strategy.target_margin)) }, [strategy.target_margin])

  useEffect(() => {
    async function load() {
      try {
        const sb = createClient()
        const { data: { user } } = await sb.auth.getUser()
        if (user) {
          const { data: prof } = await sb.from('users').select('role').eq('id', user.id).maybeSingle()
          setRole((prof as { role?: string } | null)?.role ?? null)
        }
        const [{ data: mats }, { data: svcs }, { data: fins }, { data: pts }, { data: comps }, { data: mframes }, { data: psData }, { data: facetData }, { data: sandRows }, mx, mods, delivRes, { data: priceCfg }] = await Promise.all([
          sb.from('materials').select('*').eq('active', true).order('category').order('name'),
          sb.from('services').select('*').eq('active', true),
          sb.from('financial_settings').select('*'),
          sb.from('partner_types').select('*').eq('active', true),
          sb.from('mirror_lighting_components').select('*').eq('active', true).order('sort_order').order('id'),
          sb.from('mirror_frames').select('*').eq('active', true).order('sort_order').order('id'),
          sb.from('production_settings').select('*').eq('id', 1).maybeSingle(),
          sb.from('facet_prices').select('*').eq('active', true).order('type_mm'),
          // Ставка пескоструя заведена в справочнике услуг B2B, а не в materials:
          // там строки «Пескоструй» нет вовсе, и цена подставлялась из кода.
          sb.from('b2b_services').select('id, name, cost_price, type, active').ilike('name', '%пескостру%').eq('active', true),
          loadGlassMatrix(),
          loadWasteModifiers(),
          fetch('/api/admin/pricing-formula'),
          sb.from('pricing_model_config_v2')
            .select('product_category, production_tax_percent, production_margin_percent, b2c_tax_percent, b2c_margin_percent, factory_overhead_percent, scrap_reserve_percent, packaging_cost_per_m2, active')
            .eq('product_category', 'mirror')
            .maybeSingle(),
        ])
        setMaterials(mats ?? [])
        setServices(svcs ?? [])
        setPartners(pts ?? [])
        const rawComps = (comps ?? []) as RawComponent[]
        setComponents(rawComps)
        setMirrorFrames((mframes ?? []) as MirrorFrame[])
        {
          const rows = (sandRows ?? []) as { name: string; cost_price: number | null; type: string }[]
          // Берём «по трафарету / рисунок / частичное» — именно его делает цех по
          // умолчанию; сплошное матирование стоит иначе и выбирается в B2B-вкладке.
          const row = rows.find(r => r.type === 'per_m2' && Number(r.cost_price) > 0 && /трафарет|рисун|частичн/i.test(r.name))
            ?? rows.find(r => r.type === 'per_m2' && Number(r.cost_price) > 0)
          setSandblastRate(row ? { name: row.name, costPerM2: Number(row.cost_price) } : null)
        }
        if (psData) setProdSettings(psData as ProductionSettings)
        if (facetData) setFacetPrices((facetData as FacetPrice[]).filter(f => f.active !== false))
        if (priceCfg) {
          const pc = priceCfg as Record<string, number | boolean | string | null>
          setPricingConfig({
            productionTaxPercent:    Number(pc.production_tax_percent    ?? PRICING_V2_FALLBACK.productionTaxPercent),
            productionMarginPercent: Number(pc.production_margin_percent ?? PRICING_V2_FALLBACK.productionMarginPercent),
            b2cTaxPercent:           Number(pc.b2c_tax_percent           ?? PRICING_V2_FALLBACK.b2cTaxPercent),
            b2cMarginPercent:        Number(pc.b2c_margin_percent        ?? PRICING_V2_FALLBACK.b2cMarginPercent),
            factoryOverheadPercent:  Number(pc.factory_overhead_percent  ?? PRICING_V2_FALLBACK.factoryOverheadPercent),
            scrapReservePercent:     Number(pc.scrap_reserve_percent     ?? PRICING_V2_FALLBACK.scrapReservePercent),
            packagingCostPerM2:      Number(pc.packaging_cost_per_m2     ?? PRICING_V2_FALLBACK.packagingCostPerM2),
          })
          setPricingConfigInactive(pc.active === false)
        } else if (process.env.NODE_ENV !== 'production') {
          console.warn('[mirror calculator] pricing_model_config_v2 row for product_category=mirror not found — using fallback')
        }

        if (delivRes.ok) {
          try {
            const formula = await delivRes.json() as { section: string; param_key: string; value: number }[]
            const bp = formula.find(p => p.section === 'delivery' && p.param_key === 'base_price')?.value
            const pk = formula.find(p => p.section === 'delivery' && p.param_key === 'price_per_km')?.value
            if (bp != null) setDeliveryBase(bp)
            if (pk != null) setDeliveryPerKm(pk)
          } catch {}
        }
        setMatrix(mx)
        setModifiers(mods)

        const mirrorSettings =
          (fins ?? []).find((s: FinancialSettings) => s.product_type === 'mirror_light') ??
          (fins ?? []).find((s: FinancialSettings) => s.tier === 'standard') ??
          fins?.[0] ?? null
        setSettings(mirrorSettings as FinancialSettings | null)

        const names = getMatrixNames(mx, 'cost', 'mirror')
        if (names.length) {
          setMirrorName(names[0])
          const avail = getAvailableMm(mx, names[0], 'cost', 'mirror')
          setMirrorMm(avail[0] ?? 4 as MatrixMm)
        }

        const frames = rawComps.filter(c => c.component_type === 'frame')
        if (frames.length) setFrameId(frames[0].id)
        const leds12 = rawComps.filter(c => c.component_type === 'led_strip' && c.voltage === 12)
        if (leds12.length) setLedStripId(leds12[0].id)
        const diffs = rawComps.filter(c => c.component_type === 'diffuser')
        if (diffs.length) setDiffuserId(diffs[0].id)

        // Apply prefill from detail page "Пересчитать" button
        try {
          const raw = sessionStorage.getItem('mglass_mirror_prefill')
          if (raw) {
            sessionStorage.removeItem('mglass_mirror_prefill')
            const p = JSON.parse(raw) as Record<string, unknown>
            // М2: клиент из карточки сделки — чтобы расчёт не потерял телефон
            if (p.clientName)  setClientName(String(p.clientName))
            if (p.clientPhone) setClientPhone(String(p.clientPhone))
            if (p.width)        setWidth(String(p.width))
            if (p.height)       setHeight(String(p.height))
            if (p.mirrorName)   setMirrorName(p.mirrorName as string)
            if (p.mirrorMm)     setMirrorMm(p.mirrorMm as MatrixMm)
            if (p.shape)        setShape(p.shape as MirrorShape)
            if (p.hasLighting != null) setHasLighting(Boolean(p.hasLighting))
            if (p.voltage)      setVoltage(p.voltage as 12 | 24)
            if (p.frameId)      setFrameId(p.frameId as number)
            if (p.ledStripId)   setLedStripId(p.ledStripId as number)
            if (p.psuId)        setPsuId(p.psuId as number)
            if (p.diffuserId)   setDiffuserId(p.diffuserId as number)
            if (p.buttonType)   setButtonType(p.buttonType as 'none' | 'sensor' | 'wave')
            if (p.hasSandblast != null) setHasSandblast(Boolean(p.hasSandblast))
            if (p.hasSubstrate != null) setHasSubstrate(Boolean(p.hasSubstrate))
            if (p.hasFrame != null)    setHasFrame(Boolean(p.hasFrame))
            if (p.mirrorFrameId)       setMirrorFrameId(p.mirrorFrameId as number)
            if (p.__editCalcId__)      setEditCalcId(p.__editCalcId__ as number)
            if (p.__order_group_id__)  setEditOrderGroupId(p.__order_group_id__ as string)
            if (p.__old_final_price__) setEditCalcOldPrice(p.__old_final_price__ as number)
          }
        } catch {}
      } finally {
        setLoading(false)
      }
    }
    load().catch(() => setLoading(false))
  }, [])

  function handleMirrorNameChange(name: string) {
    setMirrorName(name)
    const avail = getAvailableMm(matrix, name, 'cost', 'mirror')
    if (!avail.includes(mirrorMm)) setMirrorMm(avail[0] ?? 4 as MatrixMm)
  }

  useEffect(() => {
    if (components.length === 0) return
    const leds = components.filter(c => c.component_type === 'led_strip' && c.voltage === voltage)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (leds.length) setLedStripId(leds[0].id)
    else setLedStripId(null)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voltage])

  // Complex shape: substrate is required, frame is not used
  useEffect(() => {
    if (shape === 'complex') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setHasSubstrate(true)
      setFrameId(null)
    }
  }, [shape])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!hasLighting) { setPsuId(null); return }
    const led = components.find(c => c.id === ledStripId)
    if (!led?.power_per_meter) { setPsuId(null); return }
    const perim = (2 * ((Number(width) || 0) + (Number(height) || 0))) / 1000
    const needed = led.power_per_meter * perim / 0.8
    const psus = components
      .filter(c => c.component_type === 'power_supply' && c.voltage === voltage && (c.max_power ?? 0) >= needed)
      .sort((a, b) => (a.max_power ?? 0) - (b.max_power ?? 0))
    if (psus.length) setPsuId(psus[0].id)
    else {
      const fallback = components
        .filter(c => c.component_type === 'power_supply' && c.voltage === voltage)
        .sort((a, b) => (b.max_power ?? 0) - (a.max_power ?? 0))
      setPsuId(fallback[0]?.id ?? null)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasLighting, ledStripId, voltage, width, height, components])

  // Derived
  const mirrorNames     = getMatrixNames(matrix, 'cost', 'mirror')
  const availMm         = getAvailableMm(matrix, mirrorName, 'cost', 'mirror')
  const mirrorCostPerM2 = getMatrixPrice(matrix, mirrorName, mirrorMm, 'cost', 'mirror')
  const mirrorSalePerM2 = getMatrixPrice(matrix, mirrorName, mirrorMm, 'sale', 'mirror')
  const mirrorWastePct  = getWastePct(matrix, mirrorName, 'mirror')
  const shapeModPct     = shape === 'complex' ? getShapeModifier(modifiers, 'complex') : 0
  const mirrorMatStub   = materials.find(m => m.category === 'зеркало') ?? null

  const frames    = components.filter(c => c.component_type === 'frame')
  const leds      = components.filter(c => c.component_type === 'led_strip' && c.voltage === voltage)
  const psus      = components.filter(c => c.component_type === 'power_supply' && c.voltage === voltage)
  const diffusers = components.filter(c => c.component_type === 'diffuser')

  const selFrame    = components.find(c => c.id === frameId)    ?? null
  const selLed      = components.find(c => c.id === ledStripId) ?? null
  const selPsu      = components.find(c => c.id === psuId)      ?? null
  const selDiffuser = components.find(c => c.id === diffuserId) ?? null

  const perimeterM    = (2 * ((Number(width) || 0) + (Number(height) || 0))) / 1000
  const totalLedWatts = selLed?.power_per_meter ? selLed.power_per_meter * perimeterM : 0
  const psuLoadPct    = selPsu?.max_power && totalLedWatts > 0
    ? Math.round(totalLedWatts / selPsu.max_power * 100) : 0

  const selectedMirrorFrame = hasFrame ? (mirrorFrames.find(f => f.id === mirrorFrameId) ?? null) : null
  const frameMinuteRate = prodSettings.worker_monthly_salary /
    (prodSettings.working_days_per_month * prodSettings.working_hours_per_day * 60)
  const frameSaleMinuteRate = frameMinuteRate *
    (1 + prodSettings.overhead_percent / 100) *
    (1 + prodSettings.default_margin_percent / 100)
  // Кнопка — строка справочника комплектующих подсветки. Датчик взмаха ищем по
  // названию: отдельного component_type под него нет. Нет строки — расчёт скажет,
  // чего не хватает, вместо того чтобы подставить число из кода.
  const sensorRows = components.filter(c => c.component_type === 'sensor' && c.cost_price > 0)
  const waveRow    = components.find(c => /взмах|бесконтакт/i.test(c.name) && c.cost_price > 0) ?? null
  const buttonComponent = buttonType === 'none' ? null
    : buttonType === 'wave' ? waveRow : (sensorRows[0] ?? null)

  const selectedPartner = partners.find(p => p.id === partnerId) ?? null
  const minMargin       = strategy.min_margin
  const standardMargin  = strategy.target_margin
  const expensesPercent = settings?.tax_percent ?? 12
  const km = Number(kmFromMkad) || 0
  const deliveryCost = hasDelivery && km > 0 ? Math.round(deliveryBase + deliveryPerKm * km) : undefined

  const inputs: MirrorInputs = {
    width: Number(width) || 0, height: Number(height) || 0,
    mirrorMaterial: mirrorMatStub
      ? { ...mirrorMatStub, name: mirrorName ? `${mirrorName} ${mirrorMm} мм` : mirrorMatStub.name }
      : null,
    mirrorCostPerM2: mirrorSalePerM2 ?? mirrorCostPerM2,
    mirrorWastePct, shapeModifierPct: shapeModPct, shape,
    hasLighting, voltage,
    frame:       hasLighting && selFrame && shape !== 'complex' ? toLC(selFrame) : null,
    ledStrip:    hasLighting && selLed      ? toLC(selLed)      : null,
    powerSupply: hasLighting && selPsu      ? toLC(selPsu)      : null,
    diffuser:    hasLighting && selDiffuser ? toLC(selDiffuser) : null,
    mirrorFrame: selectedMirrorFrame,
    frameAssemblyMinuteRate: frameMinuteRate,
    frameAssemblySaleMinuteRate: frameSaleMinuteRate,
    buttonType, buttonComponent: buttonComponent ? toLC(buttonComponent) : null,
    sandblastRate,
    hasSandblast, hasSubstrate,
    substratePrice: Number(substratePrice) || 0,
    hasFacet, facetTypeMm: hasFacet ? facetTypeMm : null,
    facetCostPerM: (() => { const fp = facetPrices.find(f => f.type_mm === facetTypeMm); return fp ? fp.cost_price + fp.transport_cost : 0 })(),
    facetSalePerM: facetPrices.find(f => f.type_mm === facetTypeMm)?.sale_price ?? 0,
    hasInstallation, hasDelivery, deliveryCost,
    partnerPercent: selectedPartner?.percent ?? 0,
    discount: Number(discount) || 0,
    margin: Number(margin) || 40,
    standardMargin, tax: expensesPercent, minMargin,
  }

  const result: MirrorResult | null = useMemo(
    () => calculateMirror(inputs, materials, services),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [width, height, mirrorName, mirrorMm, mirrorCostPerM2, mirrorSalePerM2, mirrorWastePct, shapeModPct,
     shape, hasLighting, voltage, frameId, ledStripId, psuId, diffuserId,
     buttonType, buttonComponent, sandblastRate, hasSandblast, hasSubstrate, substratePrice,
     hasFacet, facetTypeMm, facetPrices,
     hasFrame, mirrorFrameId,
     hasInstallation, hasDelivery, kmFromMkad, deliveryCost, partnerId, discount, margin, expensesPercent, materials, services],
  )

  // Preview-only V2 financial model. Does NOT replace result.finalPrice /
  // result.grandTotal — both old save/PDF paths still use the original numbers.
  // V2 rebuilds the cost basket cost-only (no sale_price reads, no fallback
  // magic) via calculateMirrorUnified, then applies the single shared formula
  // basePrice = directCost / (1 - margin - tax). Services keep the same
  // sale-priced add-on logic, so the v2 grandTotal stays apples-to-apples
  // with the live grandTotal.
  //
  // Key input switch: V2 substrate uses mirrorCostPerM2 (the COST row from
  // glass_price_matrix), not mirrorSalePerM2 — eliminating the live calc's
  // double-margin on glass.
  const v2Preview = useMemo(() => {
    if (!result) return null
    return calculateMirrorUnified(
      {
        width: inputs.width,
        height: inputs.height,
        shape: inputs.shape,
        mirrorMaterial: inputs.mirrorMaterial,
        mirrorCostPriceCostRow: mirrorCostPerM2,
        mirrorWastePct: inputs.mirrorWastePct,
        shapeModifierPct: inputs.shapeModifierPct,
        hasLighting: inputs.hasLighting,
        voltage: inputs.voltage,
        frame: inputs.frame,
        ledStrip: inputs.ledStrip,
        powerSupply: inputs.powerSupply,
        diffuser: inputs.diffuser,
        mirrorFrame: inputs.mirrorFrame,
        frameAssemblyMinuteRate: inputs.frameAssemblyMinuteRate,
        buttonType: inputs.buttonType,
        hasSandblast: inputs.hasSandblast,
        hasSubstrate: inputs.hasSubstrate,
        substratePrice: inputs.substratePrice,
        hasFacet: inputs.hasFacet,
        facetTypeMm: inputs.facetTypeMm,
        facetCostPerM: inputs.facetCostPerM,
        hasInstallation: inputs.hasInstallation,
        hasDelivery: inputs.hasDelivery,
        deliveryCost: inputs.deliveryCost,
        partnerPercent: inputs.partnerPercent,
        discount: inputs.discount,
        margin: inputs.margin,
        standardMargin: inputs.standardMargin,
        tax: inputs.tax,
        minMargin: inputs.minMargin,
        // V2 Factory Cost extensions — packaging + scrap + factory overhead.
        // pricingConfig либо из БД, либо fallback. Live calc эти поля не читает.
        productionConfig: {
          factoryOverheadPercent: (pricingConfig ?? PRICING_V2_FALLBACK).factoryOverheadPercent,
          scrapReservePercent:    (pricingConfig ?? PRICING_V2_FALLBACK).scrapReservePercent,
          packagingCostPerM2:     (pricingConfig ?? PRICING_V2_FALLBACK).packagingCostPerM2,
        },
      },
      materials,
      services,
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, mirrorCostPerM2, materials, services, pricingConfig])

  // Two-stage pricing preview (read-only). Источник factory cost — v2Preview.directCost
  // (cost_price-only basket, теперь включает packaging+scrap+overhead).
  // Налог/маржа берутся из pricing_model_config_v2; fallback включается, если
  // строка в БД отсутствует/не загрузилась.
  const twoStagePreview = useMemo<TwoStagePreviewState>(() => {
    if (!result)                                  return { available: false, reason: 'Нет расчёта' }
    if (!v2Preview)                               return { available: false, reason: 'V2 cost-only себестоимость недоступна' }
    if (!mirrorCostPerM2 || mirrorCostPerM2 <= 0) return { available: false, reason: 'Для материала не заполнена закупочная себестоимость cost_price' }
    const cfg        = pricingConfig ?? PRICING_V2_FALLBACK
    const isFallback = pricingConfig === null
    const pricing = calculateMirrorTwoStagePricing({
      factoryCost: v2Preview.directCost,
      config: {
        productionTaxPercent:    cfg.productionTaxPercent,
        productionMarginPercent: cfg.productionMarginPercent,
        b2cTaxPercent:           cfg.b2cTaxPercent,
        b2cMarginPercent:        cfg.b2cMarginPercent,
      },
    })
    if (!pricing)                                 return { available: false, reason: 'Финмодель V2 не смогла посчитать цену' }
    return { available: true, pricing, config: cfg, isFallback }
    // eslint-disable-next-line react-hooks/preserve-manual-memoization
  }, [result, v2Preview, mirrorCostPerM2, pricingConfig])

  const marginNum   = result?.margin ?? 0
  const isGreen     = marginNum >= 35
  const isAmber     = !isGreen && marginNum >= minMargin
  const priceColor  = isGreen ? 'text-emerald-600' : isAmber ? 'text-amber-600' : 'text-red-600'
  const marginBadge = isGreen ? 'bg-emerald-50 text-emerald-600' : isAmber ? 'bg-amber-50 text-amber-600' : 'bg-red-50 text-red-600'
  const discountExceeded = Number(discount) > strategy.max_manager_discount

  // Inline owner-role check (lib/getRole.ts импортирует supabase-server и не
  // safe для client bundle). Список ровно тот же, что и в OWNER_ROLES.
  const isOwner = role === 'admin' || role === 'ceo' || role === 'owner'

  // V2 commercial pipeline:
  //   B2B Price (V2 production stage) → B2C base (с маржой из формы, не из admin
  //   config) → partner gross-up → discount → product after discount.
  //
  // selectedB2cMarginPercent = Number(margin) — поле «Маржа» формы (раньше
  // влияло только на live, теперь управляет B2C-наценкой V2).
  // production tax/margin и b2c tax остаются из admin config — это
  // финансовые константы организации, не «менеджерская» наценка.
  //
  // Возвращает available=false с понятной reason если знаменатель не положителен
  // (margin+tax >= 100, partner >= 100). Тогда top card / V2 секция фолбэчат
  // на live result.grandTotal.
  const v2Commercial = useMemo<
    | { available: false; reason: string }
    | {
        available:                true
        b2bPrice:                 number
        b2cTaxPercent:            number
        selectedB2cMarginPercent: number
        partnerPercent:           number
        discountPercent:          number
        b2cProductBase:           number
        productWithPartner:       number
        partnerAmount:            number
        productAfterDiscount:     number
        discountAmount:           number
      }
  >(() => {
    if (!twoStagePreview.available) return { available: false, reason: twoStagePreview.reason }
    const b2bPrice                 = twoStagePreview.pricing.b2b.price
    const b2cTaxPercent            = twoStagePreview.config.b2cTaxPercent
    const selectedB2cMarginPercent = Number(margin) || 0
    const partnerPercent           = inputs.partnerPercent
    const discountPercent          = Number(discount) || 0

    if (selectedB2cMarginPercent < 0)                                  return { available: false, reason: 'Маржа B2C не может быть отрицательной' }
    if (b2cTaxPercent + selectedB2cMarginPercent >= 100)               return { available: false, reason: 'Маржа B2C слишком высокая для выбранного налога' }
    if (partnerPercent < 0 || partnerPercent >= 100)                   return { available: false, reason: 'Партнёрский % вне диапазона' }
    if (discountPercent < 0 || discountPercent >= 100)                 return { available: false, reason: 'Скидка вне диапазона [0, 100)' }

    const denom              = 1 - b2cTaxPercent / 100 - selectedB2cMarginPercent / 100
    const b2cProductBaseRaw  = b2bPrice / denom
    const b2cProductBase     = Math.round(b2cProductBaseRaw)
    const productWithPartner = partnerPercent > 0
      ? Math.round(b2cProductBaseRaw / (1 - partnerPercent / 100))
      : b2cProductBase
    const partnerAmount         = productWithPartner - b2cProductBase
    const productAfterDiscount  = Math.round(productWithPartner * (1 - discountPercent / 100))
    const discountAmount        = productWithPartner - productAfterDiscount

    return {
      available: true,
      b2bPrice, b2cTaxPercent, selectedB2cMarginPercent, partnerPercent, discountPercent,
      b2cProductBase, productWithPartner, partnerAmount,
      productAfterDiscount, discountAmount,
    }
    // eslint-disable-next-line react-hooks/preserve-manual-memoization
  }, [twoStagePreview, margin, inputs.partnerPercent, discount])

  // Quote price routing:
  //   V2 commercial available → quotePrice = (V2 commercial pipeline product) + services
  //   V2 unavailable → quotePrice = result.grandTotal (legacy уже включает услуги).
  //
  // selectedServicesTotal берётся из result.servicesTotal — поле уже считается
  // в lib/mirrorCalculator.ts по toggles hasInstallation/hasDelivery без какой-
  // либо привязки к live-наценке/марже. Услуги в live и в V2 — одни и те же
  // строки, не зависят от модели ценообразования.
  const selectedServicesTotal = result?.servicesTotal ?? 0
  const productQuotePrice     = v2Commercial.available
    ? v2Commercial.productAfterDiscount
    : (result?.grandTotal ?? 0)
  const quotePrice            = v2Commercial.available
    ? productQuotePrice + selectedServicesTotal
    : (result?.grandTotal ?? 0)
  const quoteIsV2             = v2Commercial.available

  // Текст КП для клиента с ЕДИНОЙ ценой: суммы в тексте = quotePrice (V2), а не live.
  // mirrorCalculator генерирует clientText по live-цене — здесь подменяем только строки цен,
  // чтобы «Цена клиенту», сохранённое КП и копируемый текст всегда совпадали.
  const displayClientText = (() => {
    if (!result) return ''
    if (!quoteIsV2) return result.clientText
    return result.clientText
      .replace(`Стоимость изделия:\n${result.finalPrice.toLocaleString('ru-RU')} ₽`,
               `Стоимость изделия:\n${productQuotePrice.toLocaleString('ru-RU')} ₽`)
      .replace(`Итого с услугами:\n${result.grandTotal.toLocaleString('ru-RU')} ₽`,
               `Итого с услугами:\n${quotePrice.toLocaleString('ru-RU')} ₽`)
      .replace(`Стоимость:\n${result.finalPrice.toLocaleString('ru-RU')} ₽`,
               `Стоимость:\n${quotePrice.toLocaleString('ru-RU')} ₽`)
  })()

  const installSvc    = services.find(s => s.name.toLowerCase().includes('монтаж зеркала'))
  const deliverySvc   = services.find(s => s.name.toLowerCase().includes('доставка'))

  // Snapshot V2 commercial pipeline для сохранения в cost_breakdown.pricing_meta.
  // Используется и в add-to-cart, и в save — пишется в обе ветки одинаково.
  const v2PricingMeta = {
    pricing_model:       'v2_two_stage' as const,
    quote_price_source:  quoteIsV2 ? ('v2_b2c_commercial' as const) : ('legacy_live_fallback' as const),
    v2_product_base_price:    v2Commercial.available ? v2Commercial.b2cProductBase     : null,
    v2_partner_percent:       v2Commercial.available ? v2Commercial.partnerPercent     : null,
    v2_partner_amount:        v2Commercial.available ? v2Commercial.partnerAmount      : null,
    v2_discount_percent:      v2Commercial.available ? v2Commercial.discountPercent    : null,
    v2_discount_amount:       v2Commercial.available ? v2Commercial.discountAmount     : null,
    v2_product_final_price:   v2Commercial.available ? v2Commercial.productAfterDiscount : null,
    v2_services_total:        selectedServicesTotal,
    v2_quote_total:           quotePrice,
    v2_b2b_price:             v2Commercial.available ? v2Commercial.b2bPrice           : null,
    v2_b2c_tax_percent:       v2Commercial.available ? v2Commercial.b2cTaxPercent      : null,
    v2_b2c_margin_percent:    v2Commercial.available ? v2Commercial.selectedB2cMarginPercent : null,
    v2_unavailable_reason:    v2Commercial.available ? null : v2Commercial.reason,
  }

  function handleAddToCart() {
    if (!result) return
    addItem({
      product_type: 'mirror',
      label: `${mirrorName || 'Зеркало'} ${mirrorMm} мм ${width}×${height} мм`,
      // Complete snapshot of all selected params — needed for faithful "Пересчитать" later
      input_data: {
        width, height, mirrorName, mirrorMm, shape,
        hasLighting, voltage, frameId, ledStripId, psuId, diffuserId, buttonType,
        hasSandblast, hasSubstrate, substratePrice: Number(substratePrice) || 0,
        hasFrame, mirrorFrameId,
        hasFacet, facetTypeMm: hasFacet ? facetTypeMm : null,
        hasInstallation, hasDelivery, kmFromMkad: Number(kmFromMkad) || 0,
        partnerId, discount: Number(discount) || 0, margin: Number(margin) || 40,
      },
      // Note: CartContext.cost_breakdown типизирован strict (без pricing_meta);
      // полный V2 commercial snapshot хранится только в handleSave → calculations.cost_breakdown.
      cost_breakdown: { lines: result.costLines, totalCost: result.totalCost },
      financial_breakdown: {
        expensesPercent: result.expensesPercent, expensesAmount: result.expensesAmount,
        basePrice: result.basePrice, partnerAmount: result.partnerAmount,
        discountAmount: result.discountAmount, serviceLines: result.serviceLines,
        servicesTotal: result.servicesTotal,
      },
      base_price: result.basePrice, discount: inputs.discount,
      partner_percent: inputs.partnerPercent,
      // quotePrice = V2 B2C commercial если доступна, иначе legacy live grandTotal.
      // Менеджеру в КП попадает именно эта цена.
      final_price: quotePrice, grand_total: quotePrice,
      margin: result.margin, profit: result.profit,
      manager_bonus: result.managerBonus, client_text: displayClientText,
    })
    setMargin('40')
    setAddedToCart(true)
    setTimeout(() => setAddedToCart(false), 2000)
  }

  async function handleSave() {
    if (!result || discountExceeded) return
    setSaving(true)

    const payload = {
      product_type: 'mirror' as const,
      input_data: {
        width, height, mirrorName, mirrorMm, shape,
        hasLighting, voltage, frameId, ledStripId, psuId, diffuserId, buttonType,
        hasSandblast, hasSubstrate, substratePrice: Number(substratePrice) || 0,
        hasFrame, mirrorFrameId,
        hasFacet, facetTypeMm: hasFacet ? facetTypeMm : null,
        hasInstallation, hasDelivery, kmFromMkad: Number(kmFromMkad) || 0,
        partnerId, discount: Number(discount) || 0, margin: Number(margin) || 40,
      },
      cost_breakdown: { lines: result.costLines, totalCost: result.totalCost, pricing_meta: v2PricingMeta },
      financial_breakdown: {
        expensesPercent: result.expensesPercent, expensesAmount: result.expensesAmount,
        basePrice: result.basePrice, partnerAmount: result.partnerAmount,
        discountAmount: result.discountAmount, serviceLines: result.serviceLines,
        servicesTotal: result.servicesTotal,
      },
      base_price: result.basePrice, discount: inputs.discount,
      partner_percent: inputs.partnerPercent,
      // quotePrice = V2 B2C, если доступна; иначе legacy live grandTotal.
      // saveCalculation схема принимает только final_price (grand_total нет).
      final_price: quotePrice, margin: result.margin,
      profit: result.profit, manager_bonus: result.managerBonus,
      client_text: displayClientText,
      client_name: clientName.trim() || undefined,
      client_phone: clientPhone.trim() || undefined,
    }

    // ВАЖНО: edit mode НИКОГДА не перезаписывает оригинал.
    // Всегда сохраняем как НОВЫЙ расчёт, связывая через parent_calc_id.
    const saved = await saveCalculation({
      ...payload,
      order_group_id: editOrderGroupId ?? undefined,
      parent_calc_id: editCalcId ?? undefined,
    })
    if (saved && 'id' in saved) {
      setSavedId(saved.id ?? null)
      // После сохранения переходим на новый расчёт
      if (editCalcId) {
        setTimeout(() => { window.location.href = `/calculations/${saved.id}` }, 1200)
      }
    }
    setSaving(false)
  }

  async function handleCopy() {
    if (!result) return
    await navigator.clipboard.writeText(displayClientText)
    setCopied(true)
    setTimeout(() => setCopied(false), 2500)
  }

  if (loading) return (
    <div className="min-h-screen bg-[#f7f7f6] flex items-center justify-center">
      <div className="flex items-center gap-2 text-[#9a9a95] text-xs">
        <div className="w-4 h-4 border-2 border-[#d0d0cc] border-t-[#9a9a95] rounded-full animate-spin" />
        Загрузка...
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-[#f7f7f6]">
      <div className="max-w-[1080px] mx-auto px-4 py-4">

        {/* Header */}
        <div className="flex items-center gap-1.5 mb-4">
          <Link href="/" className="text-[11px] text-[#9a9a95] hover:text-[#6b6b66] transition-colors">← Главная</Link>
          <span className="text-[#ddd]">/</span>
          <h1 className="text-sm font-semibold text-[#111110]">Зеркало с подсветкой</h1>
        </div>

        {/* Recalculate mode banner */}
        {editCalcId && (
          <div className="mb-3 px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-3">
            <span className="text-amber-500 text-lg flex-shrink-0">⚡</span>
            <div className="flex-1 min-w-0">
              <p className="text-[12px] font-semibold text-amber-800">
                Режим пересчёта — расчёт #{editCalcId}
              </p>
              <p className="text-[11px] text-amber-700 mt-0.5">
                Цены взяты из актуального справочника.
                {editCalcOldPrice != null && result && (
                  <span>
                    {' '}Было: <strong>{editCalcOldPrice.toLocaleString('ru-RU')} ₽</strong>
                    {' → '} Сейчас: <strong className={result.grandTotal > editCalcOldPrice ? 'text-red-700' : result.grandTotal < editCalcOldPrice ? 'text-emerald-700' : ''}>
                      {result.grandTotal.toLocaleString('ru-RU')} ₽
                    </strong>
                    {result.grandTotal !== editCalcOldPrice && (
                      <span className={result.grandTotal > editCalcOldPrice ? ' text-red-600' : ' text-emerald-600'}>
                        {' '}({result.grandTotal > editCalcOldPrice ? '+' : ''}{(result.grandTotal - editCalcOldPrice).toLocaleString('ru-RU')} ₽)
                      </span>
                    )}
                  </span>
                )}
              </p>
              <p className="text-[11px] text-amber-600 mt-1">
                Оригинал расчёта #{editCalcId} останется нетронутым. Нажмите «Сохранить» — создастся новый расчёт.
              </p>
            </div>
            <a href={`/calculations/${editCalcId}`}
              className="text-[11px] text-amber-700 border border-amber-300 px-2.5 py-1 rounded-lg hover:bg-amber-100 flex-shrink-0">
              ← Вернуться
            </a>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_304px] gap-3 items-start">

          {/* ── LEFT: Configurator ─────────────────────────────────────────── */}
          <div className="bg-white rounded-xl border border-[#e8e8e5] overflow-hidden divide-y divide-[#f2f2f0]">

            {/* ① ИЗДЕЛИЕ */}
            <div className="p-4">
              <SectionLabel>Изделие</SectionLabel>
              <div className="grid grid-cols-[auto_1fr_auto] gap-5 items-start">

                {/* Dimensions */}
                <div>
                  <p className="text-[10px] text-[#a8a8a3] mb-1.5">Размеры, мм</p>
                  <div className="flex items-center gap-1.5">
                    <input type="number" value={width} onChange={e => setWidth(e.target.value)}
                      className="w-[76px] h-8 border border-[#e8e8e5] rounded-lg px-2 text-sm font-mono text-center focus:outline-none focus:border-[#9a9a95] bg-[#fafaf9] transition-colors" />
                    <span className="text-sm text-[#c4c4be]">×</span>
                    <input type="number" value={height} onChange={e => setHeight(e.target.value)}
                      className="w-[76px] h-8 border border-[#e8e8e5] rounded-lg px-2 text-sm font-mono text-center focus:outline-none focus:border-[#9a9a95] bg-[#fafaf9] transition-colors" />
                  </div>
                  {result && (
                    <p className="text-[10px] text-[#a8a8a3] mt-1.5 leading-snug">
                      {result.area} м² · {result.perimeter} пм
                      {result.totalWastePct > 0 && (
                        <> · <span className="text-amber-500">расход {result.totalWastePct}% → {result.billingArea} м²</span></>
                      )}
                    </p>
                  )}
                </div>

                {/* Mirror type */}
                <div>
                  <p className="text-[10px] text-[#a8a8a3] mb-1.5">Тип зеркала</p>
                  <div className="flex flex-wrap gap-1">
                    {mirrorNames.map(name => {
                      const n = name.toLowerCase()
                      const dot = n.includes('серебр') ? 'bg-slate-400' : n.includes('осветл') ? 'bg-sky-400' : 'bg-amber-400'
                      const active = mirrorName === name
                      return (
                        <button key={name} onClick={() => handleMirrorNameChange(name)}
                          className={`flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-xs font-medium border transition-all ${
                            active ? 'bg-[#111110] text-white border-[#111110]'
                                   : 'border-[#e8e8e5] text-[#4b4b47] hover:border-[#b8b8b4] bg-white'
                          }`}>
                          <div className={`w-2 h-2 rounded-full flex-shrink-0 ${dot}`} />
                          {name}
                        </button>
                      )
                    })}
                  </div>
                  {availMm.length > 1 && (
                    <div className="flex gap-1 mt-1.5">
                      {availMm.map(mm => (
                        <button key={mm} onClick={() => setMirrorMm(mm)}
                          className={`h-6 px-2.5 rounded-md text-[11px] font-medium border transition-all ${
                            mirrorMm === mm ? 'bg-[#111110] text-white border-[#111110]'
                                           : 'border-[#e8e8e5] text-[#6b6b66] hover:border-[#9a9a95]'
                          }`}>
                          {mm} мм
                        </button>
                      ))}
                    </div>
                  )}
                  {mirrorCostPerM2 != null && (
                    <p className="text-[10px] text-[#b8b8b4] mt-1.5">
                      Себест. {mirrorCostPerM2.toLocaleString('ru-RU')} ₽/м²
                      {mirrorSalePerM2 != null && mirrorSalePerM2 !== mirrorCostPerM2 && (
                        <> · продажн. {mirrorSalePerM2.toLocaleString('ru-RU')} ₽/м²</>
                      )}
                    </p>
                  )}
                </div>

                {/* Shape */}
                <div>
                  <p className="text-[10px] text-[#a8a8a3] mb-1.5">Форма</p>
                  <div className="flex flex-col gap-1">
                    {([
                      { v: 'rectangle', l: 'Прямоугольник' },
                      { v: 'complex',   l: 'Сложная форма' },
                    ] as { v: MirrorShape; l: string }[]).map(s => (
                      <button key={s.v} onClick={() => setShape(s.v)}
                        className={`h-7 px-3 rounded-lg text-xs font-medium border transition-all text-left whitespace-nowrap ${
                          shape === s.v ? 'bg-[#111110] text-white border-[#111110]'
                                       : 'border-[#e8e8e5] text-[#6b6b66] hover:border-[#b8b8b4] bg-white'
                        }`}>
                        {s.l}
                        {s.v === 'complex' && shapeModPct > 0 && shape === 'complex' && (
                          <span className="ml-1 opacity-50 text-[10px]">+{shapeModPct}%</span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* ② ПОДСВЕТКА */}
            <div className="p-4">
              {/* Section header + controls */}
              <div className="flex items-center justify-between mb-3">
                <SectionLabel>Подсветка</SectionLabel>
                <div className="flex items-center gap-2.5 -mt-3">
                  {hasLighting && (
                    <div className="flex bg-[#f2f2f0] rounded-lg p-0.5">
                      {([12, 24] as const).map(v => (
                        <button key={v} onClick={() => setVoltage(v)}
                          className={`px-3 py-0.5 rounded-md text-[11px] font-semibold transition-all ${
                            voltage === v ? 'bg-white text-[#111110] shadow-sm' : 'text-[#9a9a95] hover:text-[#6b6b66]'
                          }`}>
                          {v}V
                        </button>
                      ))}
                    </div>
                  )}
                  <button onClick={() => setHasLighting(!hasLighting)}
                    className={`w-9 h-5 rounded-full transition-colors relative flex-shrink-0 ${hasLighting ? 'bg-[#111110]' : 'bg-[#d0d0cc]'}`}>
                    <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow-sm transition-transform ${hasLighting ? 'translate-x-4' : 'translate-x-0.5'}`} />
                  </button>
                </div>
              </div>

              {!hasLighting && (
                <p className="text-xs text-[#a8a8a3]">Зеркало без подсветки</p>
              )}

              {hasLighting && (
                <div className="space-y-0 divide-y divide-[#f5f5f3]">

                  {/* LED strip — most important, default open */}
                  <LightingAccordion
                    label="LED-лента"
                    isOpen={lightOpen.has('led')}
                    onToggle={() => toggleLight('led')}
                    summary={selLed ? [dn(selLed), selLed.power_per_meter ? `${selLed.power_per_meter}W/м` : '', selLed.color_temp ? `${selLed.color_temp}K` : ''].filter(Boolean).join(' ') : leds.length === 0 ? 'нет позиций' : 'не выбрана'}
                    badge={totalLedWatts > 0 ? `${totalLedWatts.toFixed(0)} Вт` : undefined}
                  >
                    {leds.length === 0 ? (
                      <p className="text-xs text-[#9a9a95] py-1">
                        Нет лент для {voltage}V.{' '}
                        <a href="/admin/mirror-lighting" className="text-blue-500 hover:underline">Добавить в справочник →</a>
                      </p>
                    ) : (
                      <div className="space-y-px pt-1">
                        {leds.map(l => {
                          const temp = l.color_temp
                          const tempDot = temp && temp <= 3000 ? 'bg-amber-400' : temp && temp <= 4000 ? 'bg-yellow-200 border border-yellow-400' : 'bg-sky-300'
                          const active = ledStripId === l.id
                          return (
                            <label key={l.id}
                              className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg cursor-pointer transition-colors ${active ? 'bg-[#f4f4f2]' : 'hover:bg-[#fafaf9]'}`}>
                              <div className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center flex-shrink-0 transition-all ${active ? 'border-[#111110]' : 'border-[#d0d0cc]'}`}>
                                {active && <div className="w-1.5 h-1.5 bg-[#111110] rounded-full" />}
                              </div>
                              <input type="radio" className="hidden" checked={active} onChange={() => setLedStripId(l.id)} />
                              <div className={`w-2 h-2 rounded-full flex-shrink-0 ${tempDot}`} />
                              <div className="flex-1 min-w-0">
                                <span className="text-xs font-medium text-[#2a2a28]">{dn(l)}</span>
                                {l.power_per_meter && <span className="text-[10px] text-[#9a9a95] ml-1.5 font-mono">{l.power_per_meter}W/м</span>}
                                {temp && <span className="text-[10px] text-[#9a9a95] ml-1 font-mono">{temp}K</span>}
                              </div>
                              <div className="text-right flex-shrink-0">
                                <p className="text-[11px] font-mono text-[#4b4b47]">{l.cost_price} ₽/м</p>
                                {perimeterM > 0 && l.power_per_meter && (
                                  <p className="text-[10px] text-[#b8b8b4]">{(l.power_per_meter * perimeterM).toFixed(0)} Вт</p>
                                )}
                              </div>
                            </label>
                          )
                        })}
                      </div>
                    )}
                  </LightingAccordion>

                  {/* Frame */}
                  <LightingAccordion
                    label="Каркас (профиль)"
                    isOpen={lightOpen.has('frame')}
                    onToggle={() => toggleLight('frame')}
                    summary={selFrame ? dn(selFrame) : frames.length === 0 ? 'нет позиций' : '—'}
                    badge={selFrame ? `${selFrame.cost_price} ₽/м` : undefined}
                  >
                    {frames.length === 0 ? (
                      <p className="text-xs text-[#9a9a95] py-1">
                        <a href="/admin/mirror-lighting" className="text-blue-500 hover:underline">Добавить в справочник →</a>
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {frames.map(f => (
                          <button key={f.id} onClick={() => setFrameId(frameId === f.id ? null : f.id)}
                            className={`h-7 px-3 rounded-lg text-[11px] font-medium border transition-all ${
                              frameId === f.id ? 'bg-[#111110] text-white border-[#111110]'
                                             : 'border-[#e8e8e5] text-[#6b6b66] hover:border-[#b8b8b4]'
                            }`}>
                            {dn(f)}
                            <span className={`ml-1.5 text-[10px] ${frameId === f.id ? 'opacity-50' : 'text-[#9a9a95]'}`}>{f.cost_price}₽</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </LightingAccordion>

                  {/* PSU */}
                  <LightingAccordion
                    label="Блок питания"
                    isOpen={lightOpen.has('psu')}
                    onToggle={() => toggleLight('psu')}
                    summary={selPsu ? dn(selPsu) : psus.length === 0 ? `нет для ${voltage}V` : '—'}
                    badge={psuLoadPct > 0 ? `${psuLoadPct}% нагр.` : undefined}
                  >
                    {psus.length === 0 ? (
                      <p className="text-xs text-[#9a9a95] py-1">Нет БП для {voltage}V</p>
                    ) : (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {psus.map(p => (
                          <button key={p.id} onClick={() => setPsuId(p.id)}
                            className={`h-7 px-3 rounded-lg text-[11px] font-medium border transition-all ${
                              psuId === p.id ? 'bg-[#111110] text-white border-[#111110]'
                                           : 'border-[#e8e8e5] text-[#6b6b66] hover:border-[#b8b8b4]'
                            }`}>
                            {p.max_power} Вт
                            <span className={`ml-1.5 text-[10px] ${psuId === p.id ? 'opacity-50' : 'text-[#9a9a95]'}`}>{p.cost_price}₽</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {totalLedWatts > 0 && (
                      <p className="text-[10px] text-[#b8b8b4] mt-1.5">
                        Потребление {totalLedWatts.toFixed(0)} Вт · рекомендован ≥{(totalLedWatts / 0.8).toFixed(0)} Вт
                      </p>
                    )}
                  </LightingAccordion>

                  {/* Diffuser */}
                  <LightingAccordion
                    label="Рассеиватель"
                    isOpen={lightOpen.has('diff')}
                    onToggle={() => toggleLight('diff')}
                    summary={selDiffuser ? dn(selDiffuser) : '—'}
                    badge={selDiffuser?.cost_price ? `${selDiffuser.cost_price} ₽/м` : undefined}
                  >
                    <div className="flex flex-wrap gap-1 pt-1">
                      {diffusers.map(d => (
                        <button key={d.id} onClick={() => setDiffuserId(d.id)}
                          className={`h-7 px-3 rounded-lg text-[11px] font-medium border transition-all ${
                            diffuserId === d.id ? 'bg-[#111110] text-white border-[#111110]'
                                              : 'border-[#e8e8e5] text-[#6b6b66] hover:border-[#b8b8b4]'
                          }`}>
                          {dn(d)}
                        </button>
                      ))}
                    </div>
                  </LightingAccordion>

                  {/* Button */}
                  <LightingAccordion
                    label="Кнопка включения"
                    isOpen={lightOpen.has('btn')}
                    onToggle={() => toggleLight('btn')}
                    summary={buttonType === 'none' ? 'Не нужна' : buttonType === 'sensor' ? 'Сенсорная' : 'Взмах руки'}
                    badge={buttonType !== 'none' ? (buttonComponent ? `${buttonComponent.cost_price} ₽` : 'нет цены') : undefined}
                  >
                    <div className="flex gap-1 pt-1">
                      {([
                        { v: 'none',   l: 'Не нужна',   p: 0 },
                        { v: 'sensor', l: 'Сенсорная',  p: sensorRows[0]?.cost_price ?? 0 },
                        { v: 'wave',   l: 'Взмах руки', p: waveRow?.cost_price ?? 0 },
                      ] as { v: 'none' | 'sensor' | 'wave'; l: string; p: number }[]).map(b => (
                        <button key={b.v} onClick={() => setButtonType(b.v)}
                          className={`flex-1 h-8 rounded-lg text-[11px] font-medium border transition-all ${
                            buttonType === b.v ? 'bg-[#111110] text-white border-[#111110]'
                                              : 'border-[#e8e8e5] text-[#6b6b66] hover:border-[#b8b8b4]'
                          }`}>
                          <span>{b.l}</span>
                          {b.p > 0 && <span className={`ml-1 text-[10px] ${buttonType === b.v ? 'opacity-50' : 'text-[#9a9a95]'}`}>{b.p}₽</span>}
                        </button>
                      ))}
                    </div>
                  </LightingAccordion>

                </div>
              )}
            </div>

            {/* ③ ОПЦИИ */}
            <div className="p-4">
              <SectionLabel>Опции</SectionLabel>
              <div className="space-y-2.5">
                <OptionRow label="Пескоструйный рисунок"
                  desc={sandblastRate ? `${sandblastRate.costPerM2.toLocaleString('ru-RU')} ₽/м²` : 'нет ставки в справочнике услуг'}
                  value={hasSandblast} onClick={() => setHasSandblast(!hasSandblast)} />
                <div className="flex items-center justify-between">
                  <OptionRow
                    label={shape === 'complex' ? 'Подложка (авто: сложная форма)' : 'Подложка'}
                    value={hasSubstrate}
                    onClick={() => setHasSubstrate(!hasSubstrate)}
                  />
                  {hasSubstrate && (
                    <div className="flex items-center gap-1">
                      <input type="number" value={substratePrice} onChange={e => setSubstratePrice(e.target.value)}
                        className="w-20 h-7 border border-[#e8e8e5] rounded-lg px-2 text-xs font-mono text-right focus:outline-none focus:border-[#9a9a95] bg-[#fafaf9]" />
                      <span className="text-xs text-[#a8a8a3]">₽</span>
                    </div>
                  )}
                </div>

                {/* Facet */}
                {facetPrices.length > 0 && (
                  <>
                    <OptionRow
                      label="Фацет"
                      desc={hasFacet ? (() => { const fp = facetPrices.find(f => f.type_mm === facetTypeMm); return fp ? `${perimeterM.toFixed(2)} м × ${fp.sale_price} ₽` : '' })() : ''}
                      value={hasFacet}
                      onClick={() => {
                        const next = !hasFacet
                        setHasFacet(next)
                        if (next && facetPrices.length > 0 && !facetPrices.find(f => f.type_mm === facetTypeMm)) {
                          setFacetTypeMm(facetPrices[0].type_mm)
                        }
                      }}
                    />
                    {hasFacet && (
                      <div className="ml-6 flex gap-1 flex-wrap">
                        {facetPrices.map(f => (
                          <button key={f.type_mm} onClick={() => setFacetTypeMm(f.type_mm)}
                            className={`h-7 px-2.5 rounded-lg text-[11px] font-medium border transition-all ${
                              facetTypeMm === f.type_mm
                                ? 'bg-[#111110] text-white border-[#111110]'
                                : 'border-[#e8e8e5] text-[#4b4b47] hover:border-[#b8b8b4] bg-white'
                            }`}>
                            {f.type_mm} мм
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}

                {/* Decorative frame */}
                <OptionRow
                  label="Декоративная рамка"
                  desc={mirrorFrames.length === 0 ? '' : selectedMirrorFrame ? `+${fmt(calcFrameCost(selectedMirrorFrame, Number(width) || 0, Number(height) || 0, frameMinuteRate, frameSaleMinuteRate).totalSale)}` : ''}
                  value={hasFrame}
                  onClick={() => {
                    const next = !hasFrame
                    setHasFrame(next)
                    if (next && mirrorFrames.length > 0 && !mirrorFrameId) {
                      setMirrorFrameId(mirrorFrames[0].id)
                    }
                  }}
                />
                {hasFrame && (
                  <div className="ml-6 mt-1.5 space-y-2">
                    {mirrorFrames.length === 0 ? (
                      <p className="text-xs text-[#9a9a95]">
                        Нет рамок в справочнике.{' '}
                        <a href="/admin/mirror-frames" className="text-blue-500 hover:underline">Добавить →</a>
                      </p>
                    ) : (
                      <>
                        <div className="flex flex-wrap gap-1">
                          {mirrorFrames.map(f => {
                            const colorEntry = FRAME_COLORS.find(c => c.value === f.color)
                            const active = mirrorFrameId === f.id
                            return (
                              <button key={f.id} onClick={() => setMirrorFrameId(f.id)}
                                className={`h-7 px-2.5 rounded-lg text-[11px] font-medium border transition-all text-left ${
                                  active ? 'bg-[#111110] text-white border-[#111110]'
                                         : 'border-[#e8e8e5] text-[#4b4b47] hover:border-[#b8b8b4] bg-white'
                                }`}>
                                {f.name}
                                {colorEntry && (
                                  <span className={`ml-1.5 text-[10px] ${active ? 'opacity-50' : 'text-[#9a9a95]'}`}>
                                    {colorEntry.label.toLowerCase()}
                                  </span>
                                )}
                              </button>
                            )
                          })}
                        </div>
                        {selectedMirrorFrame && (() => {
                          const fc = calcFrameCost(selectedMirrorFrame, Number(width) || 0, Number(height) || 0, frameMinuteRate, frameSaleMinuteRate)
                          return (
                            <div className="text-[10px] text-[#9a9a95] space-y-0.5">
                              <p>Периметр {fc.perimeterM.toFixed(2)} м · профиль {fc.profileNeededM.toFixed(2)} м · {fc.whipsNeeded} хлыст{fc.whipsNeeded > 1 ? 'а' : ''} × {fc.whipLengthM} м</p>
                              <p>Остаток {fc.leftoverM.toFixed(2)} м · сборка {fc.totalMinutes} мин</p>
                              <p className="text-[#6b6b66]">Профиль {fc.profileCost.toLocaleString('ru-RU')} ₽ · сборка {fc.assemblySale.toLocaleString('ru-RU')} ₽ = <span className="font-semibold">{(fc.profileCost + fc.assemblySale).toLocaleString('ru-RU')} ₽</span></p>
                            </div>
                          )
                        })()}
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* ④ УСЛУГИ */}
            <div className="p-4">
              <SectionLabel>Услуги</SectionLabel>
              <div className="space-y-2.5">
                <OptionRow
                  label="Монтаж"
                  desc={installSvc ? fmt(installSvc.sale_price ?? installSvc.cost_price) : ''}
                  value={hasInstallation} onClick={() => setHasInstallation(!hasInstallation)}
                />
                <div>
                  <OptionRow
                    label="Доставка"
                    desc={km > 0
                      ? fmt(deliveryCost!)
                      : deliverySvc ? fmt(deliverySvc.sale_price ?? deliverySvc.cost_price) + ' · МСК' : ''}
                    value={hasDelivery} onClick={() => setHasDelivery(!hasDelivery)}
                  />
                  {hasDelivery && (
                    <div className="mt-1.5 ml-6 flex items-center gap-2">
                      <span className="text-[11px] text-[#a8a8a3]">км от МКАД</span>
                      <input type="number" min="0" max="200" value={kmFromMkad} onChange={e => setKmFromMkad(e.target.value)} placeholder="0"
                        className="w-14 h-6 border border-[#e8e8e5] rounded-md px-2 text-xs text-center focus:outline-none focus:border-[#9a9a95] bg-[#fafaf9]" />
                      {km > 0 && <span className="text-xs font-mono text-[#6b6b66]">{fmt(deliveryCost!)}</span>}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* ⑤ УСЛОВИЯ — теперь подключены к V2: маржа управляет B2C наценкой,
                партнёр делает gross-up, скидка применяется после партнёра. */}
            {settings && (
              <div className="p-4">
                <SectionLabel>Коммерческие условия V2</SectionLabel>
                <p className="text-[11px] text-[#9a9a95] -mt-2 mb-3 leading-snug">
                  Влияют на цену клиента в КП: маржа B2C, скидка и дизайнерские.
                </p>
                <PricingBlock
                  settings={settings}
                  margin={margin} onMarginChange={setMargin}
                  discount={discount} onDiscountChange={setDiscount}
                  partners={partners} partnerId={partnerId} onPartnerChange={setPartnerId}
                  actualMargin={result?.margin}
                />
              </div>
            )}
          </div>

          {/* ── RIGHT: Sticky results panel ──────────────────────────────── */}
          <div className="lg:sticky lg:top-3 space-y-2 self-start">

            {result ? (
              <>
                {/* ① Price card */}
                <div className="bg-white rounded-xl border border-[#e8e8e5] p-4">

                  {/* Main price — V2 commercial pipeline: изделие после маржи / партнёра /
                      скидки + услуги. B2B = себестоимость от производства.
                      Factory cost / live — owner diagnostics. */}
                  {v2Commercial.available ? (
                    <>
                      <p className="text-[10px] font-medium text-[#a8a8a3] uppercase tracking-[0.08em] mb-1">
                        Цена клиенту
                      </p>
                      <p className="text-[28px] font-bold font-mono leading-none tracking-tight text-emerald-700">
                        {quotePrice.toLocaleString('ru-RU')} ₽
                      </p>

                      <div className="mt-3 space-y-1">
                        <div className="flex justify-between items-baseline">
                          <span className="text-[11px] text-[#6b6b66]">Изделие</span>
                          <span className="text-[12px] font-mono text-[#4b4b47]">{fmt(productQuotePrice)}</span>
                        </div>
                        {v2Commercial.partnerAmount > 0 && (
                          <div className="flex justify-between items-baseline">
                            <span className="text-[11px] text-purple-600">Дизайнерские {v2Commercial.partnerPercent}% включены</span>
                            <span className="text-[12px] font-mono text-purple-600">+{fmt(v2Commercial.partnerAmount)}</span>
                          </div>
                        )}
                        {v2Commercial.discountAmount > 0 && (
                          <div className="flex justify-between items-baseline">
                            <span className="text-[11px] text-orange-500">Скидка {v2Commercial.discountPercent}%</span>
                            <span className="text-[12px] font-mono text-orange-500">−{fmt(v2Commercial.discountAmount)}</span>
                          </div>
                        )}
                        {selectedServicesTotal > 0 && (
                          <div className="flex justify-between items-baseline">
                            <span className="text-[11px] text-[#6b6b66]">Услуги</span>
                            <span className="text-[12px] font-mono text-[#4b4b47]">{fmt(selectedServicesTotal)}</span>
                          </div>
                        )}
                        <div className="flex justify-between items-baseline pt-1.5 mt-1.5 border-t border-[#f2f2f0]">
                          <span className="text-[11px] text-[#6b6b66]">Себестоимость от производства</span>
                          <span className="text-[12px] font-mono font-semibold text-[#2a2a28]">{fmt(v2Commercial.b2bPrice)}</span>
                        </div>
                        <p className="text-[10px] text-[#b8b8b4] mt-1 leading-snug">
                          Расчёт по финмодели V2 · маржа B2C {v2Commercial.selectedB2cMarginPercent}%
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="text-[10px] font-medium text-[#a8a8a3] uppercase tracking-[0.08em] mb-1">
                        Цена клиенту (live fallback)
                      </p>
                      <p className={`text-[26px] font-bold font-mono leading-none tracking-tight ${priceColor}`}>
                        {result.grandTotal.toLocaleString('ru-RU')} ₽
                      </p>
                      <p className="text-[10px] text-amber-600 mt-1 leading-snug">
                        V2 недоступна: {v2Commercial.reason}. КП будет создано по live-цене.
                      </p>
                    </>
                  )}

                  {/* Д2 (docs/intake/INTAKE_ROUTE.md): выбрано в комплектации, но цены в
                      справочнике нет — в себестоимость не вошло. Видно сразу, до разбивки:
                      иначе занижение выглядит как законная цена. */}
                  {result.missing.length > 0 && (
                    <div className="mt-3 px-3 py-2 bg-amber-50 rounded-lg border border-amber-200 space-y-0.5">
                      <p className="text-[11px] font-semibold text-amber-800">Нет цены в справочнике — просчёт неполный:</p>
                      {result.missing.map((m, i) => (
                        <p key={i} className="text-[11px] text-amber-700 leading-snug">• {m}</p>
                      ))}
                    </div>
                  )}

                  <div className="mt-3 pt-3 border-t border-[#f2f2f0] flex items-center justify-between gap-3">
                    <a
                      href="/admin/pricing-v2"
                      className="text-[11px] text-blue-600 hover:underline whitespace-nowrap"
                    >
                      Настроить финмодель →
                    </a>
                    {isOwner && (
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${marginBadge}`}>
                        live маржа {result.margin}%
                      </span>
                    )}
                  </div>
                </div>

                {/* ② Расчёт цены — единый блок: live-детализация + V2 финмодель + диагностика. По умолчанию свёрнут. */}
                <div className="bg-white rounded-xl border border-[#e8e8e5] overflow-hidden">
                  <button onClick={() => setIsPriceBreakdownOpen(!isPriceBreakdownOpen)}
                    className="w-full flex items-center justify-between px-4 py-3 hover:bg-[#fafaf9] transition-colors">
                    <p className="text-[10px] font-semibold text-[#a8a8a3] uppercase tracking-[0.08em]">Расчёт цены</p>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-[#9a9a95]">{fmt(quotePrice)}</span>
                      <svg className={`w-3 h-3 text-[#c4c4be] transition-transform ${isPriceBreakdownOpen ? 'rotate-180' : ''}`}
                        fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    </div>
                  </button>
                  {isPriceBreakdownOpen && (
                    <div className="px-4 pb-4 border-t border-[#f5f5f3]">

                      {/* 0. Live-маржа alert — показывать только админу */}
                      {isOwner && result.belowMinMargin && (
                        <div className="mt-3 px-3 py-2 bg-red-50 rounded-lg border border-red-100">
                          <p className="text-xs text-red-600 font-medium">Live маржа ниже минимума {minMargin}% (owner-предупреждение)</p>
                        </div>
                      )}

                      {/* ─── A. Менеджерский расчёт V2 ─────────────────────────────── */}
                      <div className="mt-3">
                        <div className="flex items-baseline justify-between mb-2">
                          <p className="text-[10px] font-semibold text-[#a8a8a3] uppercase tracking-wider">
                            Расчёт V2
                          </p>
                          <a
                            href="/admin/pricing-v2"
                            className="text-[10px] text-blue-600 hover:underline whitespace-nowrap"
                          >
                            Настроить финмодель →
                          </a>
                        </div>

                        {!v2Commercial.available ? (
                          <p className="text-[10px] text-amber-600 leading-snug">
                            Недоступна — {v2Commercial.reason}. КП будет создано по live-цене.
                          </p>
                        ) : (
                          <>
                            <div className="space-y-1.5">
                              <div className="flex items-baseline justify-between">
                                <span className="text-xs text-[#4b4b47]">Себестоимость от производства</span>
                                <span className="text-xs font-mono font-semibold text-[#2a2a28]">
                                  {fmt(v2Commercial.b2bPrice)}
                                </span>
                              </div>
                              <div className="flex items-baseline justify-between">
                                <span className="text-xs text-[#6b6b66]">B2C маржа</span>
                                <span className="text-xs font-mono text-[#6b6b66]">{v2Commercial.selectedB2cMarginPercent}%</span>
                              </div>
                              <div className="flex items-baseline justify-between">
                                <span className="text-xs text-[#4b4b47]">Цена изделия до дизайнерских</span>
                                <span className="text-xs font-mono text-[#4b4b47]">{fmt(v2Commercial.b2cProductBase)}</span>
                              </div>
                              {v2Commercial.partnerAmount > 0 && (
                                <div className="flex items-baseline justify-between">
                                  <span className="text-xs text-purple-600">Дизайнерские {v2Commercial.partnerPercent}%</span>
                                  <span className="text-xs font-mono text-purple-600">+{fmt(v2Commercial.partnerAmount)}</span>
                                </div>
                              )}
                              {v2Commercial.discountAmount > 0 && (
                                <div className="flex items-baseline justify-between">
                                  <span className="text-xs text-orange-500">Скидка {v2Commercial.discountPercent}%</span>
                                  <span className="text-xs font-mono text-orange-500">−{fmt(v2Commercial.discountAmount)}</span>
                                </div>
                              )}
                              <div className="flex items-baseline justify-between pt-1.5 border-t border-[#f0f0ee]">
                                <span className="text-xs text-[#4b4b47]">Цена изделия клиенту</span>
                                <span className="text-xs font-mono font-semibold text-[#2a2a28]">
                                  {fmt(v2Commercial.productAfterDiscount)}
                                </span>
                              </div>
                              {selectedServicesTotal > 0 && (
                                <div className="flex items-baseline justify-between">
                                  <span className="text-xs text-[#4b4b47]">Услуги</span>
                                  <span className="text-xs font-mono font-semibold text-[#2a2a28]">
                                    {fmt(selectedServicesTotal)}
                                  </span>
                                </div>
                              )}
                              <div className="flex items-baseline justify-between pt-1.5 border-t border-[#f0f0ee]">
                                <span className="text-sm font-bold text-[#111110]">Итого КП</span>
                                <span className="text-base font-mono font-bold text-emerald-700">
                                  {fmt(quotePrice)}
                                </span>
                              </div>
                            </div>

                            {/* В расчёте изделия учтено: только названия позиций, без сумм.
                                Внутренние cost-числа уходят в owner diagnostics. */}
                            {v2Preview && v2Preview.costLines.length > 0 && (
                              <div className="mt-3">
                                <p className="text-[10px] font-semibold text-[#a8a8a3] uppercase tracking-wider mb-1">В расчёте изделия учтено</p>
                                <ul className="space-y-0.5">
                                  {v2Preview.costLines.map((line, i) => (
                                    <li key={i} className="text-[11px] text-[#6b6b66] leading-snug">
                                      · {line.name}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {/* Услуги — отдельный список, не смешиваем с себестоимостью изделия */}
                            {result.serviceLines.length > 0 && (
                              <div className="mt-3">
                                <p className="text-[10px] font-semibold text-[#a8a8a3] uppercase tracking-wider mb-1">Услуги</p>
                                <ul className="space-y-0.5">
                                  {result.serviceLines.map((s, i) => (
                                    <li key={i} className="flex justify-between items-baseline text-[11px] text-[#6b6b66] leading-snug">
                                      <span>· {s.name}</span>
                                      <span className="font-mono">{fmt(s.total)} ₽</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </>
                        )}
                      </div>

                      {/* ─── B. +10% hint — от полной итоговой цены КП (изделие + услуги) ─── */}
                      {(() => {
                        // primary = quotePrice (включает услуги, если V2 доступна, иначе live grandTotal).
                        const upsell = Math.round(quotePrice * 1.1)
                        const delta  = upsell - quotePrice
                        return (
                          <div className="mt-3 w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-100">
                            <div className="min-w-0">
                              <p className="text-[11px] text-emerald-700 font-medium">Продать дороже от итоговой цены КП</p>
                              <p className="text-[10px] text-emerald-600">подсказка, не меняет цену в КП</p>
                            </div>
                            <div className="text-right whitespace-nowrap">
                              <span className="text-[11px] font-mono font-bold text-emerald-700">+10%: {fmt(upsell)}</span>
                              <span className="text-[10px] text-emerald-500 ml-1.5">+{fmt(delta)}</span>
                            </div>
                          </div>
                        )
                      })()}

                      {/* ─── C. OWNER DIAGNOSTICS — только для admin/ceo ────────────── */}
                      {isOwner && (
                        <div className="mt-4 pt-3 border-t border-dashed border-[#e0e0dc]">
                          <p className="text-[10px] font-semibold text-[#a8a8a3] uppercase tracking-wider">
                            Служебная диагностика для владельца
                          </p>
                          <p className="text-[10px] text-[#b8b8b4] mt-1 mb-3 leading-snug">
                            Внутренние числа: factory cost, V2 промежуточные и legacy live. Менеджеру не показываются.
                          </p>

                          {twoStagePreview.available && (
                            <div className="mb-3 space-y-1">
                              <div className="flex justify-between items-baseline">
                                <span className="text-[11px] text-[#6b6b66]">Внутренняя Factory Cost</span>
                                <span className="text-[11px] font-mono text-[#6b6b66]">{fmt(twoStagePreview.pricing.factoryCost)}</span>
                              </div>
                              <div className="flex justify-between items-baseline">
                                <span className="text-[11px] text-[#6b6b66]">B2B Price</span>
                                <span className="text-[11px] font-mono text-[#6b6b66]">{fmt(twoStagePreview.pricing.b2b.price)}</span>
                              </div>
                              <div className="flex justify-between items-baseline">
                                <span className="text-[11px] text-[#6b6b66]">B2C Price (admin config {twoStagePreview.config.b2cMarginPercent}%)</span>
                                <span className="text-[11px] font-mono text-[#6b6b66]">{fmt(twoStagePreview.pricing.b2c.price)}</span>
                              </div>
                              {v2Commercial.available && (
                                <>
                                  <div className="flex justify-between items-baseline pt-1 mt-1 border-t border-[#f0f0ee]">
                                    <span className="text-[11px] text-[#6b6b66]">B2C base (selected margin {v2Commercial.selectedB2cMarginPercent}%)</span>
                                    <span className="text-[11px] font-mono text-[#6b6b66]">{fmt(v2Commercial.b2cProductBase)}</span>
                                  </div>
                                  <div className="flex justify-between items-baseline">
                                    <span className="text-[11px] text-[#6b6b66]">Partner gross-up</span>
                                    <span className="text-[11px] font-mono text-[#6b6b66]">{fmt(v2Commercial.productWithPartner)}</span>
                                  </div>
                                  <div className="flex justify-between items-baseline">
                                    <span className="text-[11px] text-purple-600">Partner amount ({v2Commercial.partnerPercent}%)</span>
                                    <span className="text-[11px] font-mono text-purple-600">+{fmt(v2Commercial.partnerAmount)}</span>
                                  </div>
                                  <div className="flex justify-between items-baseline">
                                    <span className="text-[11px] text-orange-500">Discount amount ({v2Commercial.discountPercent}%)</span>
                                    <span className="text-[11px] font-mono text-orange-500">−{fmt(v2Commercial.discountAmount)}</span>
                                  </div>
                                  <div className="flex justify-between items-baseline">
                                    <span className="text-[11px] text-[#6b6b66]">Product after discount</span>
                                    <span className="text-[11px] font-mono text-[#6b6b66]">{fmt(v2Commercial.productAfterDiscount)}</span>
                                  </div>
                                </>
                              )}
                              <div className="flex justify-between items-baseline">
                                <span className="text-[11px] text-[#6b6b66]">Services Total (sale)</span>
                                <span className="text-[11px] font-mono text-[#6b6b66]">{fmt(selectedServicesTotal)}</span>
                              </div>
                              <div className="flex justify-between items-baseline pt-1 mt-1 border-t border-[#f0f0ee]">
                                <span className="text-[11px] font-semibold text-[#4b4b47]">Quote Total (saved)</span>
                                <span className="text-[11px] font-mono font-semibold text-[#4b4b47]">{fmt(quotePrice)}</span>
                              </div>
                              <div className="flex justify-between items-baseline pt-1 mt-1 border-t border-[#f0f0ee]">
                                <span className="text-[11px] text-[#6b6b66]">Legacy live price</span>
                                <span className="text-[11px] font-mono text-[#6b6b66]">{fmt(result.grandTotal)}</span>
                              </div>
                              <p className="text-[10px] text-[#b8b8b4] mt-1 leading-snug">
                                Live маржа: {result.margin}% · Live прибыль: {fmt(result.profit)}
                                {' · '}quote source: {quoteIsV2 ? 'v2_b2c_commercial' : 'legacy_live_fallback'}
                              </p>
                            </div>
                          )}

                          {twoStagePreview.available && (
                            <div className="mb-3 px-3 py-2 bg-[#f5f5f3] rounded-lg space-y-1">
                              <p className="text-[10px] font-semibold text-[#6b6b66] uppercase tracking-wider">Формула V2</p>
                              <p className="text-[10px] font-mono text-[#6b6b66] leading-snug">
                                B2B = {fmt(twoStagePreview.pricing.factoryCost)} / (1 − налог {twoStagePreview.config.productionTaxPercent}% − маржа {twoStagePreview.config.productionMarginPercent}%)
                              </p>
                              <p className="text-[10px] font-mono text-[#6b6b66] leading-snug">
                                B2C = {fmt(twoStagePreview.pricing.b2b.price)} / (1 − налог {twoStagePreview.config.b2cTaxPercent}% − маржа {twoStagePreview.config.b2cMarginPercent}%)
                              </p>
                              <p className="text-[10px] text-[#9a9a95] leading-snug pt-1">
                                накладные {twoStagePreview.config.factoryOverheadPercent}%
                                {' · '}резерв {twoStagePreview.config.scrapReservePercent}%
                                {' · '}упаковка {fmt(twoStagePreview.config.packagingCostPerM2)} ₽/м²
                              </p>
                            </div>
                          )}

                          {/* Legacy live — внутри owner-блока, без слова «итого клиенту» */}
                          <details className="mt-2">
                            <summary className="text-[10px] font-semibold text-[#a8a8a3] uppercase tracking-wider cursor-pointer hover:text-[#6b6b66]">
                              Legacy live breakdown (для сверки старой модели)
                            </summary>
                            <div className="mt-2 pl-2 border-l border-[#eaeae6] space-y-2">
                              <div>
                                <p className="text-[10px] font-semibold text-[#a8a8a3] uppercase tracking-wider mb-1">Live cost lines</p>
                                <div className="divide-y divide-[#f7f7f5]">
                                  {result.costLines.map((line, i) => (
                                    <div key={i} className="flex items-baseline justify-between py-1">
                                      <div className="flex-1 min-w-0 pr-2">
                                        <p className="text-[11px] text-[#6b6b66] truncate">{line.name}</p>
                                        <p className="text-[10px] text-[#b8b8b4]">{line.qty} {line.unit} × {line.price.toLocaleString('ru-RU')} ₽</p>
                                      </div>
                                      <span className="text-[11px] font-mono text-[#6b6b66] flex-shrink-0">
                                        {line.total.toLocaleString('ru-RU')} ₽
                                      </span>
                                    </div>
                                  ))}
                                </div>
                                <div className="flex justify-between items-baseline pt-1 mt-1 border-t border-[#f0f0ee]">
                                  <span className="text-[11px] text-[#6b6b66]">Live totalCost</span>
                                  <span className="text-[11px] font-mono text-[#6b6b66]">{fmt(result.totalCost)}</span>
                                </div>
                              </div>
                              <div>
                                <p className="text-[10px] font-semibold text-[#a8a8a3] uppercase tracking-wider mb-1">Live наценка / итог</p>
                                <PriceLine label={`Налог ${inputs.tax}%`}   value={`+${fmt(result.expensesAmount)}`} />
                                <PriceLine label={`Маржа ${inputs.margin}%`} value={`+${fmt(result.marginAmount)}`} />
                                <div className="flex justify-between items-baseline pt-1 mt-1 border-t border-[#f0f0ee]">
                                  <span className="text-[11px] text-[#6b6b66]">Live basePrice</span>
                                  <span className="text-[11px] font-mono text-[#6b6b66]">{fmt(result.basePrice)}</span>
                                </div>
                                {result.partnerAmount > 0 && (
                                  <PriceLine label={`Партнёрские ${inputs.partnerPercent}%`}
                                    value={`+${fmt(result.partnerAmount)}`} accent="text-purple-500" />
                                )}
                                {result.discountAmount > 0 && (
                                  <PriceLine label={`Скидка ${inputs.discount}%`}
                                    value={`−${fmt(result.discountAmount)}`} accent="text-orange-400" />
                                )}
                                <div className="flex justify-between items-baseline pt-1 mt-1 border-t border-[#f0f0ee]">
                                  <span className="text-[11px] text-[#6b6b66]">Live finalPrice</span>
                                  <span className="text-[11px] font-mono text-[#6b6b66]">{fmt(result.finalPrice)}</span>
                                </div>
                                {result.serviceLines.length > 0 && (
                                  <div className="flex justify-between items-baseline pt-1 mt-1">
                                    <span className="text-[11px] text-[#6b6b66]">Live услуги</span>
                                    <span className="text-[11px] font-mono text-[#6b6b66]">{fmt(result.servicesTotal)}</span>
                                  </div>
                                )}
                              </div>
                            </div>
                          </details>

                          {/* D. Аномалии конфига */}
                          <div className="mt-3 pt-2 border-t border-dotted border-[#eaeae6] space-y-1">
                            {twoStagePreview.available && twoStagePreview.isFallback && (
                              <p className="text-[10px] text-[#a8a8a3] leading-snug">
                                ⚠ config не найден в БД, применяются fallback-настройки 12/40/12/40.
                              </p>
                            )}
                            {twoStagePreview.available && !twoStagePreview.isFallback && pricingConfigInactive && (
                              <p className="text-[10px] text-[#a8a8a3] leading-snug">
                                ⚠ config в БД помечен как inactive, но используется.
                              </p>
                            )}
                            {v2Preview && Math.abs(v2Preview.grandTotal - result.grandTotal) > 2 && (
                              <p className="text-[10px] text-[#a8a8a3] leading-snug">
                                diff: V2 directCost {fmt(v2Preview.directCost)} ₽ vs live totalCost {fmt(result.totalCost)} ₽. Это нормально: V2 использует cost_price без sale_price и добавляет упаковку/резерв/накладные.
                              </p>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* ⑤ KP text */}
                <div className="bg-white rounded-xl border border-[#e8e8e5] p-4">
                  <p className="text-[10px] font-semibold text-[#a8a8a3] uppercase tracking-[0.08em] mb-2.5">Текст КП</p>
                  <pre className="text-[11px] text-[#4b4b47] whitespace-pre-wrap font-sans leading-relaxed bg-[#f9f9f8] rounded-lg p-3 mb-3 border border-[#f0f0ee]">
                    {displayClientText}
                  </pre>
                  <button onClick={handleCopy}
                    className={`w-full h-8 rounded-lg text-[11px] font-medium border transition-colors ${
                      copied
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'border-[#e8e8e5] text-[#4b4b47] hover:bg-[#fafaf9]'
                    }`}>
                    {copied ? '✓ Скопировано' : 'Копировать КП'}
                  </button>
                </div>

                {/* ⑤ Client */}
                <div className="bg-white rounded-xl border border-[#e8e8e5] p-4">
                  <p className="text-[10px] font-semibold text-[#a8a8a3] uppercase tracking-[0.08em] mb-2.5">Клиент</p>
                  <div className="grid grid-cols-2 gap-2">
                    <input type="text" value={clientName} onChange={e => setClientName(e.target.value)}
                      placeholder="Имя"
                      className="h-8 border border-[#e8e8e5] rounded-lg px-2.5 text-xs focus:outline-none focus:border-[#9a9a95] bg-[#fafaf9] transition-colors placeholder:text-[#c4c4be]" />
                    <input type="text" value={clientPhone} onChange={e => setClientPhone(e.target.value)}
                      placeholder="+7 (000) 000-00-00"
                      className="h-8 border border-[#e8e8e5] rounded-lg px-2.5 text-xs focus:outline-none focus:border-[#9a9a95] bg-[#fafaf9] transition-colors placeholder:text-[#c4c4be]" />
                  </div>
                </div>

                {/* ⑥ Actions */}
                <div className="space-y-1.5">
                  <p className={`text-[10px] leading-snug px-1 ${quoteIsV2 ? 'text-[#9a9a95]' : 'text-amber-600'}`}>
                    {quoteIsV2
                      ? selectedServicesTotal > 0
                        ? `КП будет создано по итоговой цене V2: ${fmt(quotePrice)} ₽ (изделие ${fmt(productQuotePrice)} + услуги ${fmt(selectedServicesTotal)})`
                        : `КП будет создано по цене V2: ${fmt(quotePrice)} ₽`
                      : `V2 недоступна — КП будет создано по live-цене ${fmt(quotePrice)} ₽`}
                  </p>
                  <button onClick={handleSave} disabled={saving || discountExceeded}
                    title={discountExceeded ? `Скидка превышает лимит ${strategy.max_manager_discount}%` : undefined}
                    className={`w-full h-10 text-white rounded-xl text-sm font-semibold disabled:opacity-40 transition-colors ${
                      editCalcId
                        ? 'bg-amber-600 hover:bg-amber-700 active:bg-amber-800'
                        : 'bg-[#111110] hover:bg-[#27272a] active:bg-[#3f3f46]'
                    }`}>
                    {saving
                      ? 'Сохранение...'
                      : savedId
                        ? `✓ Новый расчёт #${savedId} создан`
                        : editCalcId
                          ? `Сохранить как новый расчёт`
                          : 'Сохранить расчёт'
                    }
                  </button>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button onClick={handleCopy}
                      className="h-9 border border-[#e8e8e5] rounded-xl text-xs font-medium text-[#4b4b47] hover:bg-[#fafaf9] transition-colors">
                      {copied ? '✓ КП скопировано' : 'Копировать КП'}
                    </button>
                    <button onClick={handleAddToCart}
                      className={`h-9 rounded-xl text-xs font-medium border transition-colors ${
                        addedToCart
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'border-[#e8e8e5] text-[#4b4b47] hover:bg-[#fafaf9]'
                      }`}>
                      {addedToCart ? '✓ В корзине' : '+ В корзину'}
                    </button>
                  </div>
                </div>

                {/* What's Next */}
                {savedId && (
                  <div className="bg-[#f0f7ff] rounded-xl border border-[#c7dcf5] p-3">
                    <p className="text-[10px] font-semibold text-[#0071e3] uppercase tracking-wider mb-2">
                      Расчёт #{savedId} сохранён
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {[
                        { href: `/calculations/${savedId}/print`, label: '📄 PDF КП', target: '_blank' },
                        { href: `/calculations/${savedId}`,       label: '✏️ Открыть' },
                        { href: '/calculations',                   label: '📋 История' },
                      ].map(l => (
                        <a key={l.href} href={l.href} target={l.target}
                          className="h-8 flex items-center justify-center text-[11px] font-medium bg-white border border-[#dde8f5] rounded-lg text-[#3b3b38] hover:bg-[#f5f9ff] transition-colors">
                          {l.label}
                        </a>
                      ))}
                      <button onClick={() => { setSavedId(null); setClientName(''); setClientPhone(''); window.scrollTo(0, 0) }}
                        className="h-8 flex items-center justify-center text-[11px] font-medium bg-white border border-[#dde8f5] rounded-lg text-[#3b3b38] hover:bg-[#f5f9ff] transition-colors">
                        ➕ Новый
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="bg-white rounded-xl border border-[#e8e8e5] p-8 text-center">
                <p className="text-xs text-[#a8a8a3]">Введите размеры и выберите параметры</p>
              </div>
            )}

            <ProductVisualization type="mirror" inputs={inputs} role={role} />

            <CartSection />
          </div>

        </div>
      </div>
    </div>
  )
}
