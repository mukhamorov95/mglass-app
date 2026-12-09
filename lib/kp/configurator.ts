import { M_MODELS } from '@/lib/configurator/arrangement'
import type { MDims, MVariant } from '@/components/configurator/scene/assembly'

// Конфигурация душевой, с которой клиент открывает конфигуратор из КП по ссылке.
// Лежит в content КП (content.configurator) и в варианте, который клиент сохранил.
// Приходит и из публичной страницы, поэтому разбирается строго: только известные поля.

export type KpConfig = {
  model: string
  dims: MDims
  finishId?: string
  glassType?: string
  choice?: Record<string, string>
  qtyChoice?: Record<string, number>
  variant?: MVariant
  hingesPerDoor?: number
  tier?: 'budget' | 'premium'
}

const num = (v: unknown, min: number, max: number): number | undefined => {
  const n = Number(v)
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : undefined
}
const str = (v: unknown, max = 60): string | undefined =>
  typeof v === 'string' && v.length > 0 && v.length <= max ? v : undefined
const strMap = (v: unknown): Record<string, string> | undefined => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined
  const out: Record<string, string> = {}
  for (const [k, x] of Object.entries(v).slice(0, 20)) { const s = str(x, 80); if (s && k.length <= 40) out[k] = s }
  return out
}
const numMap = (v: unknown): Record<string, number> | undefined => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined
  const out: Record<string, number> = {}
  for (const [k, x] of Object.entries(v).slice(0, 20)) { const n = num(x, 0, 20); if (n != null && k.length <= 40) out[k] = n }
  return out
}

const MOUNTS = ['perp90', 'diag45', 'stabilizer', 'ceiling'] as const
const FRAMES = ['partial', 'perimeter'] as const
const SPANS = ['opening', 'panel'] as const

export function parseKpConfig(raw: unknown): KpConfig | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const model = str(r.model, 8)
  if (!model || !M_MODELS.some(m => m.code === model)) return null
  const d = (r.dims ?? {}) as Record<string, unknown>
  const width = num(d.width, 200, 6000), height = num(d.height, 500, 3500)
  if (width == null || height == null) return null
  const dims: MDims = { width, height }
  const width2 = num(d.width2, 100, 6000); if (width2 != null) dims.width2 = width2
  const doorWidth = num(d.doorWidth, 200, 2000); if (doorWidth != null) dims.doorWidth = doorWidth
  const trayDepth = num(d.trayDepth, 100, 3000); if (trayDepth != null) dims.trayDepth = trayDepth
  const ceilingHeight = num(d.ceilingHeight, 500, 5000); if (ceilingHeight != null) dims.ceilingHeight = ceilingHeight
  const v = (r.variant ?? {}) as Record<string, unknown>
  const variant: MVariant = {}
  if (MOUNTS.includes(v.mount as typeof MOUNTS[number])) variant.mount = v.mount as MVariant['mount']
  if (FRAMES.includes(v.profileFrame as typeof FRAMES[number])) variant.profileFrame = v.profileFrame as MVariant['profileFrame']
  const out: KpConfig = { model, dims }
  const finishId = str(r.finishId, 20); if (finishId) out.finishId = finishId
  const glassType = str(r.glassType, 20); if (glassType) out.glassType = glassType
  const choice = strMap(r.choice); if (choice && Object.keys(choice).length) out.choice = choice
  const qtyChoice = numMap(r.qtyChoice); if (qtyChoice && Object.keys(qtyChoice).length) out.qtyChoice = qtyChoice
  if (SPANS.includes(v.glassSpan as typeof SPANS[number])) variant.glassSpan = v.glassSpan as MVariant['glassSpan']
  if (Object.keys(variant).length) out.variant = variant
  const hpd = num(r.hingesPerDoor, 2, 4); if (hpd != null) out.hingesPerDoor = hpd
  if (r.tier === 'premium' || r.tier === 'budget') out.tier = r.tier
  return out
}

// Короткая подпись варианта для менеджера: «М4 · 1450 × 2200 · дверь 650».
export function kpConfigLabel(c: KpConfig): string {
  const parts = [`${c.model} · ${c.dims.width} × ${c.dims.height}`]
  if (c.dims.width2) parts.push(`вторая сторона ${c.dims.width2}`)
  if (c.dims.doorWidth) parts.push(`дверь ${c.dims.doorWidth}`)
  if (c.hingesPerDoor && c.hingesPerDoor > 2) parts.push(`${c.hingesPerDoor} петли`)
  return parts.join(' · ')
}
