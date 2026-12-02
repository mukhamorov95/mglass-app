import { NextResponse } from 'next/server'
import { requireAnyPageAccess } from '@/lib/apiAuth'
import { createServiceClient } from '@/lib/supabase-service'
import { pageAll } from '@/lib/supabase/pageAll'
import { buildCorpusDefaults, type CorpusDefault, type CorpusPosition } from '@/lib/b2b/corpusDefaults'

// Д5 (docs/intake/INTAKE_ROUTE.md): состав по умолчанию — из корпуса просчётов.
// Отдаём ТОЛЬКО состав и его знаменатель: ни цен, ни клиентов, ни сумм. Поэтому
// маршрут открыт всем, кому открыт сам калькулятор, а не только владельцу.

const WINDOW_DAYS = 180
const TTL_MS = 10 * 60 * 1000

let cache: { at: number; defaults: CorpusDefault[]; positions: number; orders: number } | null = null

type OrderRow = { items: unknown }

const asNum = (v: unknown): number | null => {
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function toPositions(rows: OrderRow[]): CorpusPosition[] {
  const out: CorpusPosition[] = []
  for (const r of rows) {
    const items = Array.isArray(r.items) ? r.items : []
    for (const raw of items) {
      if (!raw || typeof raw !== 'object') continue
      const it = raw as Record<string, unknown>
      const services = Array.isArray(it.services) ? it.services : []
      out.push({
        materialId: asNum(it.materialId),
        thickness: asNum(it.thickness),
        hasTempering: it.hasTempering === true,
        serviceIds: services
          .map(s => (s && typeof s === 'object' ? asNum((s as Record<string, unknown>).id) : null))
          .filter((x): x is number => x != null),
      })
    }
  }
  return out
}

export async function GET() {
  const guard = await requireAnyPageAccess(['/calculator/b2b'])
  if (guard instanceof NextResponse) return guard

  if (cache && Date.now() - cache.at < TTL_MS) {
    return NextResponse.json({ ...cache, cached: true, windowDays: WINDOW_DAYS })
  }

  const svc = createServiceClient()
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString()
  try {
    // Читаем корпус целиком: срез по лимиту страницы дал бы правило по последней
    // странице и выглядел бы так же правдоподобно.
    const rows = await pageAll<OrderRow>(
      (from, to) => svc.from('b2b_orders').select('items').gte('created_at', since).order('id', { ascending: true }).range(from, to),
    )
    const positions = toPositions(rows)
    cache = { at: Date.now(), defaults: buildCorpusDefaults(positions), positions: positions.length, orders: rows.length }
    return NextResponse.json({ ...cache, cached: false, windowDays: WINDOW_DAYS })
  } catch (e) {
    // Пустой ответ здесь выглядел бы как «правил нет»; говорим, что корпус не прочитан.
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Корпус просчётов не прочитан' },
      { status: 500 },
    )
  }
}
