import { NextRequest, NextResponse } from 'next/server'
import { getInstallerActor, listCrews, listInstallers, loadTrips } from '@/lib/installations/installerServer'
import { addDays, mskToday } from '@/lib/installations/installers'
import { lossReport } from '@/lib/installations/faults'

// «Где теряем»: доделки и рекламации по причинам (замер, производство, монтаж, другое)
// и доля монтажей, закрытых с первого раза, по бригадам и людям. Владелец и логист.
// ?from=YYYY-MM-DD&to=YYYY-MM-DD (по умолчанию текущий месяц).
const ISO = /^\d{4}-\d{2}-\d{2}$/

export async function GET(req: NextRequest) {
  const actor = await getInstallerActor()
  if (actor instanceof NextResponse) return actor
  if (actor.kind !== 'office') return NextResponse.json({ error: 'Доступ запрещён' }, { status: 403 })
  const sp = req.nextUrl.searchParams
  const today = mskToday()
  const from = ISO.test(sp.get('from') ?? '') ? sp.get('from')! : `${today.slice(0, 7)}-01`
  const to = ISO.test(sp.get('to') ?? '') ? sp.get('to')! : today
  try {
    // Доделка через два месяца после монтажа тоже считается против монтажа.
    const loadTo = [addDays(to, 60), today].sort().at(-1)!
    const [installers, crews, trips] = await Promise.all([listInstallers(), listCrews(), loadTrips(from, loadTo)])
    return NextResponse.json(lossReport(trips, installers, crews, { from, to }))
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
