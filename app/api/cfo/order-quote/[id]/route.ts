import { NextResponse } from 'next/server'
import { requireRole } from '@/lib/apiAuth'
import { createServiceClient } from '@/lib/supabase-service'
import { loadReferences } from '@/lib/lab/store'
import { quoteOrder, coverageOf, type OrderRow } from '@/lib/economics/orderQuote'
import { DEFAULT_TARGET_PROFIT } from '@/lib/economics/mdRate'
import { currentMdRate } from '@/lib/lab/mdRate'
import type { TechProfile } from '@/lib/economics/engine/technology'

// Границы цены одного заказа по физическому потреблению ресурсов (этап Ц2). Только владелец,
// CEO и CFO: ответ содержит себестоимость и ставки, выведенные из окладов. Наружу это не уходит
// ни в каком виде — публичный ответ Ц6 будет отдельным типом без разбивки.
export const dynamic = 'force-dynamic'

const RANGE = { lo: 'lo', hi: 'hi' } as const

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireRole(['admin', 'ceo', 'cfo'])
  if (guard instanceof NextResponse) return guard

  const { id } = await params
  const orderId = Number(id)
  if (!Number.isInteger(orderId) || orderId <= 0) return NextResponse.json({ error: 'id — целое число' }, { status: 400 })

  const url = new URL(req.url)
  const p = url.searchParams.get('profile')
  const profile: TechProfile = p === 'with_coarse' ? 'with_coarse' : 'detailed'
  const rawProfit = url.searchParams.get('profit')
  const profit = rawProfit == null ? DEFAULT_TARGET_PROFIT : Number(rawProfit)
  if (!Number.isFinite(profit) || profit < 0 || profit > 100_000_000) {
    return NextResponse.json({ error: 'profit — целевая прибыль месяца в рублях, 0…100 000 000' }, { status: 400 })
  }

  const svc = createServiceClient()
  const [{ data: order, error }, refs] = await Promise.all([
    svc.from('b2b_orders')
      .select('id, custom_number, total_after_discount, total_sale_inc_vat, items, notes')
      .eq('id', orderId).single(),
    loadReferences(),
  ])
  if (error || !order) return NextResponse.json({ error: 'Заказ не найден' }, { status: 404 })
  if (!refs.tech) return NextResponse.json({ error: `Технический справочник не прочитан: ${refs.problems.join('; ') || 'нет данных'}` }, { status: 503 })

  const rate = await currentMdRate({ svc, tech: refs.tech, finance: refs.finance, profile, profit })
  const quote = quoteOrder({
    order: order as OrderRow, tech: refs.tech, finance: refs.finance, profile,
    mdRatePerHour: rate.why ? null : rate.mid,
  })

  return NextResponse.json({
    quote, coverage: coverageOf(quote), mdRate: rate, profit,
    source: refs.source, profile, range: RANGE,
  })
}
