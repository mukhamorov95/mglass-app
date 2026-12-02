// Снимок цен просчёта: ставки и строки справочника, по которым посчитана эта сумма.
//
// Зачем. В заказе лежат готовые числа (pricePerM2, costMaterial, saleIncVat), но не
// лежат ставки, из которых они получены. После применения нового прайса старый просчёт
// уже нельзя ни пересчитать, ни объяснить: «почему вышло столько» отвечать нечем, а
// сравнить «до и после» правки расчёта не с чем.
//
// Что кладём: ТОЛЬКО использованное этим просчётом — материалы позиций, услуги позиций,
// фацет и отверстия нужных размеров, ставки B2B и финансовые проценты. Весь справочник
// в каждую строку заказа класть нельзя: он растёт, а снимок должен остаться читаемым.

import type { B2BMaterial, B2BService } from '@/lib/types'
import type { B2BRates } from '@/lib/b2b/rates'
import type { HolePrice } from '@/lib/b2b/holePrices'

export const PRICE_SNAPSHOT_VERSION = 1 as const

export type SnapshotMaterial = {
  id: number; name: string; thickness: number
  cost_price: number; sale_price: number; waste_percent: number
}

export type SnapshotService = {
  id: number; name: string; type: string
  value: number; cost_price: number
}

export type SnapshotFacet = { type_mm: number; cost_price: number; sale_price: number; transport_cost: number }

export type PriceSnapshot = {
  v: typeof PRICE_SNAPSHOT_VERSION
  takenAt: string
  rates: B2BRates
  /** НДС просчёта. Маржа листового стекла живёт в самих ценах справочника,
   *  а пороги — в rates.marginTarget/marginMin, поэтому отдельного процента маржи здесь нет. */
  finance: { vatPercent: number }
  materials: SnapshotMaterial[]
  services: SnapshotService[]
  facet: SnapshotFacet[]
  holes: HolePrice[]
  /** Справочники, из которых не нашлось ни одной строки под использованное — дыра, а не пустота. */
  missing: string[]
}

export type FacetPriceRow = {
  type_mm: number
  cost_price: number | string
  sale_price?: number | string | null
  transport_cost?: number | string | null
  active?: boolean
}

export type SnapshotSources = {
  materials: B2BMaterial[]
  services: B2BService[]
  facetPrices: FacetPriceRow[]
  holePrices: HolePrice[]
  rates: B2BRates
  /** НДС просчёта. Маржа листового стекла живёт в самих ценах справочника,
   *  а пороги — в rates.marginTarget/marginMin, поэтому отдельного процента маржи здесь нет. */
  finance: { vatPercent: number }
}

const n = (v: unknown): number => {
  const x = Number(v)
  return Number.isFinite(x) ? x : 0
}

/**
 * Снимок по готовым позициям просчёта. Чистая функция: что на входе — то и в снимке,
 * никаких обращений к базе, поэтому её можно звать и с сервера, и из браузера.
 */
/** Ровно то, что снимку нужно от позиции: остальное к ставкам отношения не имеет. */
export type SnapshotItem = {
  materialId?: number | null
  services?: { id?: number | null }[]
  hasFacet?: boolean
  facetTypeMm?: number | null
  holes?: { d: number; n: number }[]
}

export function buildPriceSnapshot(
  items: SnapshotItem[],
  src: SnapshotSources,
  takenAt: string = new Date().toISOString(),
): PriceSnapshot {
  const matIds = new Set<number>()
  const svcIds = new Set<number>()
  const facetMm = new Set<number>()
  const holeMm = new Set<number>()

  for (const it of items) {
    if (it.materialId) matIds.add(Number(it.materialId))
    for (const s of it.services ?? []) if (s?.id) svcIds.add(Number(s.id))
    if (it.hasFacet && it.facetTypeMm) facetMm.add(Number(it.facetTypeMm))
    for (const h of it.holes ?? []) if (h?.d) holeMm.add(Number(h.d))
  }

  const materials: SnapshotMaterial[] = src.materials
    .filter(m => matIds.has(Number(m.id)))
    .map(m => ({
      id: Number(m.id), name: m.name, thickness: n(m.thickness),
      cost_price: n(m.cost_price), sale_price: n(m.sale_price), waste_percent: n(m.waste_percent),
    }))

  // Услуги позиции могут быть синтетическими (надбавка за габарит, вырез, отверстие) —
  // у таких нет строки справочника, и это не дыра: их цена целиком в самой позиции.
  const services: SnapshotService[] = src.services
    .filter(s => svcIds.has(Number(s.id)))
    .map(s => ({ id: Number(s.id), name: s.name, type: String(s.type), value: n(s.value), cost_price: n(s.cost_price) }))

  const facet: SnapshotFacet[] = src.facetPrices
    .filter(f => f.active !== false && facetMm.has(Number(f.type_mm)))
    .map(f => ({
      type_mm: Number(f.type_mm), cost_price: n(f.cost_price),
      sale_price: n(f.sale_price), transport_cost: n(f.transport_cost),
    }))

  const holes = holeMm.size > 0 ? src.holePrices : []

  const missing: string[] = []
  if (matIds.size > 0 && materials.length === 0) missing.push('материалы')
  if (facetMm.size > 0 && facet.length === 0) missing.push('фацет')
  if (holeMm.size > 0 && holes.length === 0) missing.push('отверстия')

  return {
    v: PRICE_SNAPSHOT_VERSION,
    takenAt,
    rates: src.rates,
    finance: src.finance,
    materials, services, facet, holes, missing,
  }
}

/** Снимок читаемой строкой — для карточки просчёта и для журнала. */
export function snapshotSummary(s: PriceSnapshot | null | undefined): string {
  if (!s) return 'снимка цен нет'
  const d = new Date(s.takenAt)
  const when = Number.isNaN(d.getTime()) ? s.takenAt : d.toLocaleString('ru-RU')
  const parts = [
    `${s.materials.length} материал(ов)`,
    `${s.services.length} услуг(и)`,
    s.facet.length > 0 ? `фацет ${s.facet.length}` : '',
    s.holes.length > 0 ? `отверстия ${s.holes.length}` : '',
  ].filter(Boolean)
  const hole = s.missing.length > 0 ? ` · не нашлось: ${s.missing.join(', ')}` : ''
  return `цены на ${when}: ${parts.join(', ')}${hole}`
}
