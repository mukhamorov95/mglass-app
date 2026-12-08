import { NextRequest, NextResponse } from 'next/server'
import { getInstallerActor, listInstallers, loadTrips, tripsOf, type InstallerRow } from '@/lib/installations/installerServer'
import { addDays, buildWeek, installerStats, mskToday } from '@/lib/installations/installers'

// Кабинет монтажника: неделя вперёд (с висящими) и статистика месяца.
// Монтажник — только свой; владелец и логист — любой по ?installerId.
// Денег здесь нет: смысл «суммы монтажа» ещё не решён (MONTAGE_ROUTE.md, решение 1).

const monthBounds = (ym: string) => {
  const [y, m] = ym.split('-').map(Number)
  const from = `${ym}-01`
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
  return { from, to }
}

export async function GET(req: NextRequest) {
  const actor = await getInstallerActor()
  if (actor instanceof NextResponse) return actor
  const today = mskToday()
  const monthParam = req.nextUrl.searchParams.get('month')
  const month = monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : today.slice(0, 7)

  let me: InstallerRow | null = actor.kind === 'installer' ? actor.installer : null
  let installers: { id: number; name: string }[] | undefined
  if (actor.kind === 'office') {
    const all = (await listInstallers()).filter(i => i.active)
    installers = all.map(i => ({ id: i.id, name: i.name }))
    const wanted = Number(req.nextUrl.searchParams.get('installerId'))
    me = all.find(i => i.id === wanted) ?? all[0] ?? null
  }
  if (!me) return NextResponse.json({ me: null, installers: installers ?? [], today })

  const { from: mFrom, to: mTo } = monthBounds(month)
  // Окно: висящие за 90 дней, неделя вперёд, выбранный месяц и 60 дней после него —
  // чтобы видеть, была ли доделка или рекламация после монтажа.
  const from = [addDays(today, -90), mFrom].sort()[0]
  const to = [addDays(today, 7), addDays(mTo, 60)].sort().at(-1)!
  try {
    const mine = tripsOf(await loadTrips(from, to), me)
    const week = buildWeek(mine, today)
    const monthTrips = mine.filter(t => t.scheduled_date && t.scheduled_date >= mFrom && t.scheduled_date <= mTo)
    return NextResponse.json({
      today, month,
      me: { id: me.id, name: me.name, photo_url: me.photo_url },
      installers,
      week,
      stats: installerStats(monthTrips, today, mine),
      monthTrips: monthTrips.filter(t => t.status !== 'canceled').reverse(),
    })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
