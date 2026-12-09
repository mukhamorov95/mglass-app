import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { requirePageAccess } from '@/lib/apiAuth'
import { loadMirrorPricingData, mirrorCost, type MirrorCostRequest } from '@/lib/mirror/mirrorCost'
import type { MirrorChain } from '@/lib/mirror/mirrorChain'

export const dynamic = 'force-dynamic'

// Цена зеркала для вкладки «Расчёт» (маршрут З5). Сам расчёт — lib/mirror/mirrorCost:
// тем же кодом сайт зеркал считает цены «от».
// Себестоимость считается ЗДЕСЬ и наружу уходит спецификацией. В браузер
// закупочные цены не отдаём — этим болен старый /calculator/mirror.
// Сам ответ — себестоимость (строки с закупкой, glassCost, directCost), поэтому
// пускаем только тех, кто может открыть вкладку «Расчёт».

export async function POST(req: NextRequest) {
  const guard = await requirePageAccess('/calculator/build')
  if (guard instanceof NextResponse) return guard

  const b = await req.json().catch(() => null) as MirrorCostRequest | null
  if (!b?.width || !b?.height) return NextResponse.json({ full: false, error: 'нужны размеры' }, { status: 400 })

  const data = await loadMirrorPricingData(createServiceClient())
  const { quote, chain, parts, finance, mirrorSource, quantity } = mirrorCost(data, b)
  // Наружу — колонки цепочки без разборов estimate: строки себестоимости уже в quote.
  const cols = (c: MirrorChain) => { const { ooo: _o, ip: _i, ...rest } = c; void _o; void _i; return rest }
  const chainCols = cols(chain)

  return NextResponse.json({
    full: true,
    price: { ...quote, mirrorSource, quantity },
    chain: chainCols,
    parts: parts ? { mirror: cols(parts.mirror), frame: cols(parts.frame) } : null,
    finance,
  }, { headers: { 'Cache-Control': 'no-store' } })
}
