import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { addDays, mskToIso } from '@/lib/measure/slots'
import { loadMeasurers, requireMeasureActor } from '@/lib/measure/server'
import { measurerStats, type StatRow } from '@/lib/measure/stats'
import { isStatPeriod, mskToday, periodRange, type StatPeriod } from '@/lib/team-stats/period'

export const dynamic = 'force-dynamic'

const LIMIT = 5000

// Статистика замерщиков за период (lib/measure/stats.ts). Без адресов и телефонов —
// только счётчики. Круг видимости:
//  · all (владелец, офис, коммерческий) — все замерщики, рейтинг;
//  · measurer — только своя строка и своё место из скольких;
//  · own (менеджер) — нет доступа: статистика замерщиков не его зона.
// Service-role — после проверки круга; фильтр по замерщику — в запросе, не после.
export async function GET(req: NextRequest) {
  const actor = await requireMeasureActor()
  if (actor instanceof NextResponse) return actor
  if (actor.scope === 'own') return NextResponse.json({ error: 'Статистику замерщиков видит руководство' }, { status: 403 })

  const raw = req.nextUrl.searchParams.get('period')
  const period: StatPeriod = isStatPeriod(raw) ? raw : '30d'
  const today = mskToday()
  const range = periodRange(period, today)
  const fromIso = `"${mskToIso(range.from, '00:00')}"`
  const toIso = `"${mskToIso(addDays(range.to, 1), '00:00')}"`

  const svc = createServiceClient()
  // Всё открытое (висит, впереди) + проведённое и отменённое в периоде.
  const q = svc.from('measure_requests')
    .select('id, status, is_repeat, measurer_id, measurer_name, scheduled_at, cancelled_at, visit_price, actual_price, visit_payment, result_note, photos')
    .not('measurer_id', 'is', null)
    .or(`status.in.(scheduled,issue),and(status.eq.done,scheduled_at.gte.${fromIso},scheduled_at.lt.${toIso}),and(status.eq.cancelled,cancelled_at.gte.${fromIso},cancelled_at.lt.${toIso})`)
    .limit(LIMIT)
  // Ранг замерщику нужен среди всех, но строки других ему не уходят — режем ответ ниже.
  const { data, error } = await q
  if (error) return NextResponse.json({ error: `Статистика не загрузилась: ${error.message}` }, { status: 500 })

  try {
    const measurers = await loadMeasurers(svc)
    const all = measurerStats((data ?? []) as StatRow[], measurers.map(m => ({ id: m.id, name: m.name })), range, today)
    const stats = actor.scope === 'measurer' ? all.filter(s => s.id === actor.userId) : all
    return NextResponse.json({
      period, range, today,
      total: all.length,
      stats,
      truncated: (data?.length ?? 0) >= LIMIT,
    })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
