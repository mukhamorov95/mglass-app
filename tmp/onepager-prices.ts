import { readFileSync } from 'fs'
import { createClient } from '@supabase/supabase-js'
import { prepPricedMaterials } from '@/lib/b2bMaterialPricing'
import { computeQuoteItem } from '@/lib/b2b/computeQuote'
import { loadB2BRates } from '@/lib/b2b/rates'
import { effectiveItemTotal, type FacetPrice } from '@/lib/b2bCalculator'
import { retailLine } from '@/lib/partner/counter'
import type { SurchargeRule } from '@/lib/surcharges'
import type { B2BMaterial } from '@/lib/types'

const env = Object.fromEntries(readFileSync('.env.local', 'utf8').split('\n').filter(l => /^[A-Z_]+=/.test(l)).map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, '')] }))
const svc = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)

async function main() {
  const [{ data: mats }, { data: matrix }, { data: facets }, { data: surcharges }, loaded] = await Promise.all([
    svc.from('b2b_materials').select('*').eq('active', true),
    svc.from('glass_price_matrix').select('name,category,price_type,t4,t5,t6,t8,t10,waste_pct'),
    svc.from('facet_prices').select('*').eq('active', true),
    svc.from('b2b_surcharge_rules').select('*').eq('active', true).order('sort_order'),
    loadB2BRates(svc),
  ])
  if (loaded.missing.length) console.log('MISSING RATES', loaded.missing)
  const priced = prepPricedMaterials((mats ?? []) as B2BMaterial[], (matrix ?? []) as Array<Record<string, unknown>>)
  const byId = new Map(priced.map(m => [m.id, m]))
  const fp = (facets ?? []) as FacetPrice[]
  console.log('facet types', fp.map(f => (f as unknown as { type_mm: number }).type_mm).join(','))
  const ex = [
    { label: 'Зеркало серебро 4 мм, 600×800, кромка полированная', id: 60, w: 600, h: 800, t: false, f: false, holes: false },
    { label: 'Зеркало серебро 4 мм, 500×1600 (в прихожую)', id: 60, w: 500, h: 1600, t: false, f: false, holes: false },
    { label: 'Зеркало серебро 4 мм, 500×1600 с фацетом 10 мм', id: 60, w: 500, h: 1600, t: false, f: true, holes: false },
    { label: 'Стекло закалённое 8 мм прозрачное, 900×2000, с отверстиями (душ)', id: 4, w: 900, h: 2000, t: true, f: false, holes: true },
    { label: 'Стекло закалённое 6 мм осветлённое, 600×2000 (фартук)', id: 52, w: 600, h: 2000, t: true, f: false, holes: false },
    { label: 'Полка закалённая 8 мм, 250×600', id: 4, w: 250, h: 600, t: true, f: false, holes: false },
  ]
  for (const e of ex) {
    const m = byId.get(e.id)!
    const it = computeQuoteItem({ material: m, width: e.w, height: e.h, quantity: 1, hasTempering: e.t, hasFacet: e.f, facetTypeMm: e.f ? 10 : null, hasHoles: e.holes, shape: 'rect', applyMinPrice: true },
      { facetPrices: fp, surchargeRules: (surcharges ?? []) as SurchargeRule[], rates: loaded.rates })
    const list = it.saleIncVat
    const partner = effectiveItemTotal({ ...it, localId: 'x' }, 10)
    console.log(JSON.stringify({ label: e.label, name: m.name, area: it.totalAreaNet, list, partner, retail_partner_x125: retailLine(partner, 25), retail_list_x125: retailLine(list, 25), retail_partner_x139: retailLine(partner, 39), margin: it.margin }))
  }
}
main()
