import { NextRequest, NextResponse } from 'next/server'
import { getInstallerActor, listCrews, listInstallers, loadTrips } from '@/lib/installations/installerServer'
import { addDays, buildBoard, mskToday, type KindFilter } from '@/lib/installations/installers'

// Рейтинг монтажников и бригад для руководства (К3): владелец и логист.
// ?from=YYYY-MM-DD&to=YYYY-MM-DD (по умолчанию текущий месяц) &kind=all|install|rework|claim|stage.
// Денег нет — смысл «суммы монтажа» не решён.
const ISO = /^\d{4}-\d{2}-\d{2}$/
const KINDS: KindFilter[] = ['all', 'install', 'rework', 'claim', 'stage']

export async function GET(req: NextRequest) {
  const actor = await getInstallerActor()
  if (actor instanceof NextResponse) return actor
  if (actor.kind !== 'office') return NextResponse.json({ error: 'Доступ запрещён' }, { status: 403 })
  const sp = req.nextUrl.searchParams
  const today = mskToday()
  const from = ISO.test(sp.get('from') ?? '') ? sp.get('from')! : `${today.slice(0, 7)}-01`
  const to = ISO.test(sp.get('to') ?? '') ? sp.get('to')! : today
  const kind = (KINDS.includes(sp.get('kind') as KindFilter) ? sp.get('kind') : 'all') as KindFilter
  try {
    // Висящие — за 90 дней до сегодня, «с первого раза» — 60 дней после периода.
    const loadFrom = [addDays(today, -90), from].sort()[0]
    const loadTo = [addDays(to, 60), today].sort().at(-1)!
    const [installers, crews, trips] = await Promise.all([listInstallers(), listCrews(), loadTrips(loadFrom, loadTo)])
    return NextResponse.json({ from, to, kind, today, ...buildBoard(installers, crews, trips, { from, to, today, kind }) })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
