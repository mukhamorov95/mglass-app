// Расчёты и эскизы для коннектора Claude. Цену считают формулы приложения —
// те же, что у визуализатора (/api/configurator/quote) и быстрого калькулятора;
// модель только передаёт параметры и показывает результат. Ничего не сохраняют.

import { M_MODELS, getModel } from '@/lib/configurator/arrangement'
import { serverQuote } from '@/lib/configurator/serverQuote'
import { buildWithVariant } from '@/lib/configurator/quoteContract'
import { runQuickCalcTool, type QuickCalcProductType } from '@/lib/ai-tools/quickCalcTool'
import { generateMirrorSVG } from '@/lib/svg/generateMirrorSVG'
import { generateLoftSVG } from '@/lib/svg/generateLoftSVG'
import type { MirrorInputs, MirrorShape } from '@/lib/mirrorCalculator'
import type { LoftInputs, LoftSystemType } from '@/lib/loftCalculator'
import type { ToolDef } from './tools'
import { ToolInputError } from './errors'

const num = (v: unknown): number | undefined => (v == null || v === '' ? undefined : Number.isFinite(Number(v)) ? Number(v) : undefined)
const mm = (v: unknown, name: string): number => {
  const n = num(v)
  if (n == null || n <= 0) throw new ToolInputError(`${name}: размер в мм`)
  return Math.round(n)
}

export type ImageOut = { data: string; mimeType: string }

// SVG → PNG, чтобы Claude увидел эскиз картинкой. sharp ставится вместе с Next;
// если его нет — отдаём только SVG текстом.
export async function svgToPng(svg: string): Promise<ImageOut | null> {
  try {
    const sharp = (await import('sharp')).default
    const buf = await sharp(Buffer.from(svg), { density: 192 }).flatten({ background: '#ffffff' }).png().toBuffer()
    return { data: buf.toString('base64'), mimeType: 'image/png' }
  } catch { return null }
}

const esc = (s: string) => s.replace(/[<&>]/g, c => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;' }[c]!))

// Эскиз душевой: стёкла комплекта развёрнуты в ряд, в масштабе, с размерами.
export function showerPanesSvg(title: string, panes: { role: string; w: number; h: number }[]): string {
  const PAD = 40, GAP = 30, H_PX = 300
  const maxH = Math.max(...panes.map(p => p.h), 1)
  const k = H_PX / maxH
  const widths = panes.map(p => Math.max(p.w * k, 20))
  const W = PAD * 2 + widths.reduce((a, b) => a + b, 0) + GAP * Math.max(panes.length - 1, 0)
  let x = PAD
  const parts: string[] = []
  panes.forEach((p, i) => {
    const w = widths[i], h = p.h * k, y = PAD + 20 + (H_PX - h)
    const door = p.role === 'door'
    parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${door ? '#dbeafe' : '#eef6f8'}" stroke="#334155" stroke-width="2"/>`)
    parts.push(`<text x="${x + w / 2}" y="${y + h / 2}" font-size="14" text-anchor="middle" fill="#334155">${door ? 'дверь' : 'стекло'}</text>`)
    parts.push(`<text x="${x + w / 2}" y="${PAD + 20 + H_PX + 22}" font-size="13" text-anchor="middle" fill="#111">${p.w} мм</text>`)
    parts.push(`<text x="${x + w / 2}" y="${y - 6}" font-size="12" text-anchor="middle" fill="#64748b">h ${p.h}</text>`)
    x += w + GAP
  })
  const H = PAD * 2 + 20 + H_PX + 30
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(W)}" height="${H}" viewBox="0 0 ${Math.round(W)} ${H}" font-family="Arial, sans-serif"><rect width="100%" height="100%" fill="#fff"/><text x="${PAD}" y="${PAD - 6}" font-size="16" font-weight="bold" fill="#111">${esc(title)}</text>${parts.join('')}</svg>`
}

const MODEL_CODES = M_MODELS.map(m => m.code)
const MODEL_HELP = M_MODELS.map(m => `${m.code} — ${m.name}`).join('; ')

async function showerQuote(a: Record<string, unknown>) {
  const model = String(a.model ?? '').replace(/^M/i, 'М')
  if (!MODEL_CODES.includes(model)) throw new ToolInputError(`model: одна из ${MODEL_HELP}`)
  const dims = {
    width: mm(a.width, 'width'), height: mm(a.height, 'height'),
    ...(num(a.width2) ? { width2: mm(a.width2, 'width2') } : {}),
    ...(num(a.door_width) ? { doorWidth: mm(a.door_width, 'door_width') } : {}),
  }
  const thickness = num(a.thickness) === 10 ? 10 : 8
  const assembly = buildWithVariant(getModel(model), dims, thickness)
  const panes = assembly.glass.map(g => ({ role: g.role, w: Math.round(g.size[0] * 1000), h: Math.round(g.size[1] * 1000) }))
  if (a.price === false) return { r: null, panes, model, dims }
  const r = await serverQuote({
    model, dims, thickness,
    tier: a.tier === 'premium' ? 'premium' : 'budget',
    glassType: typeof a.glass_type === 'string' ? a.glass_type : undefined,
    // Доставка — переменная (выплата монтажникам 3 500 ₽ Москва / 5 000 ₽ область): по умолчанию в смете (P0, 09.12.2026).
    withDelivery: a.with_delivery !== false,
    floors: num(a.floors),
    km: num(a.km),
    orderItems: num(a.order_items),
    withMeasure: a.with_measure !== false,
    withInstall: a.with_install !== false,
  })
  return { r, panes, model, dims }
}

export const CALC_TOOLS: ToolDef[] = [
  {
    name: 'shower_quote',
    title: 'Смета душевой',
    description: `Цена душевой по комплекту модели — сметчиком от ИП (как визуализатор): цена при целевой и минимальной марже, себестоимость стекла и фурнитуры, строки комплекта, раскрой стёкол, подсказки по петлям. Модели: ${MODEL_HELP}. Размеры в мм.`,
    inputSchema: {
      type: 'object',
      properties: {
        model: { type: 'string', enum: MODEL_CODES, description: 'Модель душевой' },
        width: { type: 'number', description: 'Ширина, мм' },
        height: { type: 'number', description: 'Высота, мм' },
        width2: { type: 'number', description: 'Вторая сторона для угловых и трапеции, мм' },
        door_width: { type: 'number', description: 'Ширина двери, мм (для распашных)' },
        thickness: { type: 'number', enum: [8, 10], description: 'Толщина стекла, по умолчанию 8' },
        tier: { type: 'string', enum: ['budget', 'premium'], description: 'Линейка фурнитуры, по умолчанию budget' },
        glass_type: { type: 'string', description: 'Тип стекла (прозрачное, осветлённое, тонированное…), если не стандарт' },
        with_delivery: { type: 'boolean', description: 'С доставкой, по умолчанию да. false — только если клиент забирает сам' },
        floors: { type: 'number', description: 'Этаж (для подъёма без лифта)' },
        km: { type: 'number', description: 'Км за МКАД' },
        order_items: { type: 'number', description: 'Сколько изделий в заказе (делят замер и доставку)' },
        with_measure: { type: 'boolean', description: 'С замером, по умолчанию да. false — цена изделия без замера' },
        with_install: { type: 'boolean', description: 'С монтажом, по умолчанию да. false — без монтажа (клиент ставит сам по схеме)' },
      },
      required: ['model', 'width', 'height'],
    },
    readOnly: true,
    async run(a) {
      const { r, panes } = await showerQuote(a)
      if (!r) throw new Error('расчёт не выполнен')
      {
        return {
          price_for_client: r.smeta.priceTarget, price_at_min_margin: r.smeta.priceMin,
          complete: r.complete, smeta: r.smeta, kit_cost: { glass: r.price.glassCost, hardware: r.price.hardwareCost, lines: r.price.lines },
          glass_panes_mm: panes, advice: r.advice, price_version: r.provenance,
        }
      }
    },
  },
  {
    name: 'quick_calc',
    title: 'Быстрый расчёт',
    description: 'Быстрая цена изделия по формулам калькулятора приложения: mirror (зеркало), shower (душевая по старой схеме). Размеры в мм. Для душевых точнее shower_quote. Лофт (loft) отключён: быстрый расчёт перегородки занижал цену в разы — считать полной сметой. Если ok=false из‑за неполной себестоимости — цену клиенту не называть.',
    inputSchema: {
      type: 'object',
      properties: {
        product_type: { type: 'string', enum: ['mirror', 'loft', 'shower'] },
        width: { type: 'number', description: 'мм' },
        height: { type: 'number', description: 'мм' },
        quantity: { type: 'number' },
        installation_required: { type: 'boolean' },
        options: {
          type: 'object',
          description: 'Зеркало: hasLighting, buttonType (none|sensor|wave), hasSandblast, shape (rectangle|circle|oval), mirrorType (silver|crystal_vision), thicknessMm. Лофт: sections, divisions, systemType (fixed|sliding|swing). Душевая: model (M1…), tier, hardwareColor, glassType, width2.',
        },
      },
      required: ['product_type', 'width', 'height'],
    },
    readOnly: true,
    async run(a) {
      return runQuickCalcTool({
        product_type: a.product_type as QuickCalcProductType,
        width: Number(a.width), height: Number(a.height),
        quantity: a.quantity == null ? undefined : Number(a.quantity),
        installation_required: a.installation_required === true,
        options: (a.options && typeof a.options === 'object' ? a.options : {}) as never,
      })
    },
  },
  {
    name: 'draw_product',
    title: 'Эскиз изделия',
    description: 'Эскиз с размерами: shower (стёкла комплекта модели в развёртке), mirror (зеркало: форма, подсветка, кнопка), loft (перегородка: секции, деления, тип системы). Возвращает картинку и SVG.',
    inputSchema: {
      type: 'object',
      properties: {
        product_type: { type: 'string', enum: ['shower', 'mirror', 'loft'] },
        width: { type: 'number', description: 'мм' },
        height: { type: 'number', description: 'мм' },
        model: { type: 'string', enum: MODEL_CODES, description: 'Для душевой' },
        width2: { type: 'number', description: 'Душевая: вторая сторона, мм' },
        door_width: { type: 'number', description: 'Душевая: ширина двери, мм' },
        shape: { type: 'string', enum: ['rectangle', 'circle', 'oval'], description: 'Зеркало' },
        has_lighting: { type: 'boolean', description: 'Зеркало' },
        button: { type: 'string', enum: ['none', 'sensor', 'wave'], description: 'Зеркало' },
        sections: { type: 'number', description: 'Лофт' },
        divisions: { type: 'number', description: 'Лофт: горизонтальные деления' },
        system: { type: 'string', enum: ['fixed', 'sliding', 'swing'], description: 'Лофт' },
        profile_color: { type: 'string', enum: ['black', 'chrome', 'gold', 'graphite', 'white'], description: 'Лофт' },
      },
      required: ['product_type', 'width', 'height'],
    },
    readOnly: true,
    async run(a) {
      {
        let svg: string, summary: unknown
        if (a.product_type === 'shower') {
          const { panes, model, dims } = await showerQuote({ ...a, model: a.model ?? 'М2', price: false })
          svg = showerPanesSvg(`Душевая ${model} · ${dims.width}${dims.width2 ? `×${dims.width2}` : ''}×${dims.height} мм`, panes)
          summary = { model, glass_panes_mm: panes }
        } else if (a.product_type === 'mirror') {
          const inputs = {
            width: mm(a.width, 'width'), height: mm(a.height, 'height'),
            shape: (['rectangle', 'circle', 'oval'].includes(a.shape as string) ? a.shape : 'rectangle') as MirrorShape,
            hasLighting: a.has_lighting === true,
            buttonType: (['sensor', 'wave'].includes(a.button as string) ? a.button : 'none') as MirrorInputs['buttonType'],
            hasSandblast: false, hasFacet: false, facetTypeMm: null, mirrorFrame: null, mirrorMaterial: null,
          } as unknown as MirrorInputs
          svg = generateMirrorSVG(inputs)
          summary = { width: inputs.width, height: inputs.height, shape: inputs.shape, lighting: inputs.hasLighting }
        } else if (a.product_type === 'loft') {
          const inputs = {
            width: mm(a.width, 'width'), height: mm(a.height, 'height'),
            sections: Math.max(1, Math.min(12, Math.round(num(a.sections) ?? 3))),
            divisions: Math.max(0, Math.min(8, Math.round(num(a.divisions) ?? 0))),
            systemType: (['sliding', 'swing'].includes(a.system as string) ? a.system : 'fixed') as LoftSystemType,
            glassMaterial: null,
          } as unknown as LoftInputs
          svg = generateLoftSVG({ inputs, profileColor: typeof a.profile_color === 'string' ? a.profile_color : 'black' })
          summary = { width: inputs.width, height: inputs.height, sections: inputs.sections, divisions: inputs.divisions, system: inputs.systemType }
        } else {
          throw new ToolInputError('product_type: shower | mirror | loft')
        }
        const png = await svgToPng(svg)
        return { summary, svg, ...(png ? { _images: [png] } : {}) }
      }
    },
  },
]
