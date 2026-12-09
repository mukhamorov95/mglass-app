import { calcItem, itemMarginPct, effectiveItemTotal, type B2BRates } from '@/lib/b2bCalculator'
import {
  runCuttingOptimizer, isRemnant, DEFAULT_CUTTING_SETTINGS,
  type CuttingSettings, type PieceGroup, type MaterialCuttingResult,
} from '@/lib/cuttingOptimizer'
import type { B2BMaterial } from '@/lib/types'
import { quote, pickMaterial } from './quoter'
import { emptyLine, said, withDefaults, type EdgeKind, type QuoteResult, type QuoteSpec, type SpecLine } from './quoteSpec'

// Просчёт резки стекла для воронки «Производство» (B2B, коннектор Claude).
//
// Цену клиенту называет сметчик (lib/b2b/quoter.ts) — тот же calcItem, что у менеджера.
// Здесь к его ответу добавлено то, чего не видно в чате с клиентом, но нужно владельцу:
//   • себестоимость и маржа по строкам (из того же calcItem);
//   • раскрой на листе (lib/cuttingOptimizer, тот же, что в цеху) — сколько листов,
//     КПД и деловые остатки ГАБАРИТАМИ (ш×в мм), а не квадратными метрами (просьба
//     владельца 09.12: на склад кладут кусок, а не метры).
// Модели здесь нет: она передаёт позиции и показывает ответ.

export const GLASS_LABELS = ['прозрачное', 'осветлённое', 'матовое', 'бронза', 'тонированное', 'зеркало', 'зеркало тонированное'] as const

export type GlassLineInput = {
  material: string
  thickness: number
  width: number
  height: number
  quantity?: number
  tempered?: boolean
  edge?: EdgeKind
  holes?: number
  cutouts?: number
}

export function specFromLines(lines: GlassLineInput[], inquiryId: number | null = null): QuoteSpec {
  return {
    inquiryId,
    delivery: null,
    comment: null,
    lines: lines.map((l, i) => {
      const s: SpecLine = emptyLine(i + 1)
      return {
        ...s,
        material: l.material ? said(l.material) : null,
        thicknessMm: l.thickness ? said(l.thickness) : null,
        widthMm: l.width ? said(Math.round(l.width)) : null,
        heightMm: l.height ? said(Math.round(l.height)) : null,
        quantity: l.quantity ? said(Math.round(l.quantity)) : null,
        tempered: l.tempered != null ? said(l.tempered) : null,
        edge: l.edge ? said(l.edge) : null,
        holes: l.holes ? said(l.holes) : null,
        cutouts: l.cutouts ? said(l.cutouts) : null,
      }
    }),
  }
}

export type CostLine = { n: number; title: string; quantity: number; price: number; cost: number; marginPct: number; billedM2: number; netM2: number }

export type OffcutOut = { size: string; w: number; h: number; x: number; y: number }
export type SheetOut = {
  n: number
  efficiencyPct: number
  pieces: { label: string; x: number; y: number; w: number; h: number; rotated: boolean }[]
  /** Деловой остаток: от порога (400×800 по умолчанию) — на стеллаж. */
  offcuts: OffcutOut[]
}
export type LayoutOut = {
  material: string
  sheet: string
  sheetsNeeded: number
  avgEfficiencyPct: number
  /** Материал целыми листами по себестоимости — для сравнения с расходом из справочника. */
  sheetsCost: number
  sheets: SheetOut[]
  notPlaced: string[]
}

export type GlassQuoteOut = {
  result: QuoteResult
  costs: CostLine[] | null
  totals: { price: number; cost: number; marginPct: number } | null
  layouts: LayoutOut[]
}

export type GlassQuoteDeps = {
  materials: B2BMaterial[]
  rates: B2BRates
  discountPercent?: number
  cutting?: CuttingSettings
}

const fmt = (w: number, h: number) => `${Math.round(Math.max(w, h))}×${Math.round(Math.min(w, h))} мм`

export function glassQuote(spec: QuoteSpec, deps: GlassQuoteDeps): GlassQuoteOut {
  const result = quote(spec, deps)
  if (result.kind !== 'quote') return { result, costs: null, totals: null, layouts: [] }

  const discount = deps.discountPercent ?? 0
  const costs: CostLine[] = []
  const groups = new Map<string, PieceGroup>()
  const matByKey = new Map<string, B2BMaterial>()

  for (const raw of spec.lines) {
    const l = withDefaults(raw)
    const p = pickMaterial(l.material!.value, l.thicknessMm!.value, deps.materials)
    if (!p.ok) continue // quote() уже отказал бы; страховка
    const m = p.material
    const w = l.widthMm!.value, h = l.heightMm!.value, q = l.quantity!.value
    const tempered = l.tempered?.value ?? false
    // Ровно те же аргументы, что в quoter.quote — иначе цена здесь и в смете разойдутся.
    const item = { ...calcItem(m, w, h, q, m.waste_percent, tempered, [], false, null, [], false, 2, null, [], true, deps.rates), localId: `q${l.n}` }
    costs.push({
      n: l.n,
      title: `${m.name}, ${m.thickness} мм, ${w}×${h} мм`,
      quantity: q,
      price: effectiveItemTotal(item, discount),
      cost: item.costWithVat,
      marginPct: itemMarginPct(item, discount),
      billedM2: item.totalAreaBilled,
      netM2: item.totalAreaNet,
    })

    const key = String(m.id)
    matByKey.set(key, m)
    const g = groups.get(key) ?? {
      pieces: [], materialLabel: `${m.name} ${m.thickness} мм`, category: m.category,
      sheetWidth: m.sheet_width || 3210, sheetHeight: m.sheet_height || 2250,
      sheetEdge: m.sheet_edge_mm ?? 0,
      patternDirection: m.pattern_direction ?? 'none',
      sheetFormats: m.sheet_formats,
    }
    for (let i = 0; i < q; i++) {
      g.pieces.push({
        id: `${l.n}-${i + 1}`, width: w, height: h, label: `п${l.n} ${w}×${h}`,
        orderId: 0, orderClientName: '', materialKey: key, canRotate: true, itemIndex: l.n - 1,
      })
    }
    groups.set(key, g)
  }

  const settings = deps.cutting ?? DEFAULT_CUTTING_SETTINGS
  const layouts = runCuttingOptimizer(groups, settings).map(r => layoutOut(r, matByKey.get(r.materialKey), settings))

  const price = costs.reduce((s, c) => s + c.price, 0)
  const cost = costs.reduce((s, c) => s + c.cost, 0)
  // Маржа заказа — взвешенная по выручке (как itemMarginPct, только суммой).
  const exVat = price * 100 / 122
  const costExVat = cost * 100 / 122
  const marginPct = exVat > 0 ? Math.round((1 - costExVat / exVat) * 100) : 0
  return { result, costs, totals: { price, cost, marginPct }, layouts }
}

function layoutOut(r: MaterialCuttingResult, m: B2BMaterial | undefined, settings: CuttingSettings): LayoutOut {
  const sheetM2 = r.sheetWidth * r.sheetHeight / 1_000_000
  return {
    material: r.materialLabel,
    sheet: `${r.sheetWidth}×${r.sheetHeight} мм${r.sheetEdge ? ` (кромка ${r.sheetEdge} мм)` : ''}`,
    sheetsNeeded: r.sheetsNeeded,
    avgEfficiencyPct: r.avgEfficiency,
    sheetsCost: Math.round(r.sheetsNeeded * sheetM2 * (m?.cost_price ?? 0)),
    sheets: r.sheets.map(sh => ({
      n: sh.index + 1,
      efficiencyPct: sh.efficiency,
      pieces: sh.pieces.map(p => ({ label: p.label, x: Math.round(p.x), y: Math.round(p.y), w: Math.round(p.w), h: Math.round(p.h), rotated: p.rotated })),
      offcuts: sh.remnants
        .filter(o => isRemnant(o.w, o.h, settings))
        .map(o => ({ size: fmt(o.w, o.h), w: Math.round(o.w), h: Math.round(o.h), x: Math.round(o.x), y: Math.round(o.y) })),
    })),
    notPlaced: r.unplacedPieces.map(p => p.label),
  }
}

// ── Картинка раскроя ──────────────────────────────────────────────────────────

const esc = (s: string) => s.replace(/[<&>]/g, c => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;' }[c]!))

/** Листы раскроя в масштабе: детали — голубые, деловые остатки — зелёные с габаритом. */
export function layoutSvg(layouts: LayoutOut[], sheetW = 3210, sheetH = 2250): string {
  const SCALE = 0.2, PAD = 30, GAP = 50
  const rows: string[] = []
  let y = PAD
  for (const L of layouts) {
    for (const sh of L.sheets) {
      const [w, h] = L.sheet.match(/\d+/g)!.slice(0, 2).map(Number)
      const sw = (w || sheetW) * SCALE, shh = (h || sheetH) * SCALE
      rows.push(`<text x="${PAD}" y="${y + 14}" font-size="14" font-weight="bold" fill="#111">${esc(`${L.material} — лист ${sh.n} из ${L.sheetsNeeded}, ${L.sheet}, КПД ${sh.efficiencyPct}%`)}</text>`)
      const top = y + 22
      rows.push(`<rect x="${PAD}" y="${top}" width="${sw}" height="${shh}" fill="#f1f5f9" stroke="#334155" stroke-width="1.5"/>`)
      for (const p of sh.pieces) {
        const px = PAD + p.x * SCALE, py = top + p.y * SCALE, pw = p.w * SCALE, ph = p.h * SCALE
        rows.push(`<rect x="${px}" y="${py}" width="${pw}" height="${ph}" fill="#bfdbfe" stroke="#1e3a8a" stroke-width="1"/>`)
        if (pw > 40 && ph > 14) rows.push(`<text x="${px + pw / 2}" y="${py + ph / 2 + 4}" font-size="11" text-anchor="middle" fill="#1e3a8a">${esc(`${p.w}×${p.h}`)}</text>`)
      }
      for (const o of sh.offcuts) {
        const ox = PAD + o.x * SCALE, oy = top + o.y * SCALE, ow = o.w * SCALE, oh = o.h * SCALE
        rows.push(`<rect x="${ox}" y="${oy}" width="${ow}" height="${oh}" fill="#bbf7d0" fill-opacity="0.6" stroke="#166534" stroke-dasharray="4 3"/>`)
        if (ow > 50 && oh > 14) rows.push(`<text x="${ox + ow / 2}" y="${oy + oh / 2 + 4}" font-size="11" text-anchor="middle" fill="#166534">${esc(o.size)}</text>`)
      }
      const off = sh.offcuts.length ? `Деловой остаток: ${sh.offcuts.map(o => o.size).join(', ')}` : 'Деловых остатков нет'
      rows.push(`<text x="${PAD}" y="${top + shh + 18}" font-size="13" fill="#166534">${esc(off)}</text>`)
      y = top + shh + 18 + GAP
    }
  }
  const W = PAD * 2 + sheetW * SCALE
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(W)}" height="${Math.round(y)}" viewBox="0 0 ${Math.round(W)} ${Math.round(y)}" font-family="Arial, sans-serif"><rect width="100%" height="100%" fill="#fff"/>${rows.join('')}</svg>`
}
