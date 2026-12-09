import { type NextRequest } from 'next/server'
import { withCors, corsPreflight } from '@/lib/configurator/cors'
import { saveProject } from '@/lib/configurator/projects'

// Сохранить «Мой 3D-проект» — публично (путь /api/configurator/ открыт в middleware).
// Персональных данных здесь нет: только состав душевой. Ограничение частоты — от мусора.
const LIMIT_PER_HOUR = 30
const hits = new Map<string, number[]>()
function rateLimited(ip: string): boolean {
  const now = Date.now(), hourAgo = now - 3_600_000
  const list = (hits.get(ip) ?? []).filter(t => t > hourAgo)
  if (list.length >= LIMIT_PER_HOUR) { hits.set(ip, list); return true }
  list.push(now); hits.set(ip, list)
  if (hits.size > 500) for (const [k, v] of hits) if (!v.some(t => t > hourAgo)) hits.delete(k)
  return false
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  if (rateLimited(ip)) return withCors({ error: 'Слишком часто. Попробуйте позже.' }, { status: 429 })
  const body = await req.json().catch(() => null) as { config?: unknown; source?: unknown } | null
  const saved = await saveProject(body?.config, typeof body?.source === 'string' ? body.source : null)
  if (!saved) return withCors({ error: 'Не удалось сохранить проект' }, { status: 400 })
  return withCors({ token: saved.token, priceProduct: saved.priceProduct, priceTurnkey: saved.priceTurnkey })
}

export async function OPTIONS() { return corsPreflight() }
