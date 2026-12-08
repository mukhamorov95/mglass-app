import { NextRequest, NextResponse } from 'next/server'
import { getInstallerActor, loadTrip, updateTrip } from '@/lib/installations/installerServer'
import { belongsTo, installerCanSet, mskToday, type TripStatus } from '@/lib/installations/installers'

// Отметка выезда из кабинета: «Сделано», «Не закончено» (с причиной) или вернуть в работу.
// Монтажник — только свой выезд и не раньше дня выезда; офис (владелец, логист) — любой.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getInstallerActor()
  if (actor instanceof NextResponse) return actor
  const id = Number((await params).id)
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Нет такого выезда' }, { status: 404 })

  const body = await req.json().catch(() => ({})) as { status?: string; note?: string }
  const next = body.status as TripStatus
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : ''
  if (next === 'unfinished' && !note) return NextResponse.json({ error: 'Напишите, что осталось сделать' }, { status: 400 })

  const trip = await loadTrip(id)
  if (!trip) return NextResponse.json({ error: 'Нет такого выезда' }, { status: 404 })

  if (actor.kind === 'installer') {
    if (!belongsTo(trip, actor.installer)) return NextResponse.json({ error: 'Это не ваш выезд' }, { status: 403 })
    const why = installerCanSet(trip, next, mskToday())
    if (why) return NextResponse.json({ error: why }, { status: 400 })
  } else if (!['planned', 'done', 'unfinished', 'canceled'].includes(next)) {
    return NextResponse.json({ error: 'Неизвестный статус' }, { status: 400 })
  }

  const closing = next === 'done'
  try {
    await updateTrip(id, {
      status: next,
      closed_at: closing ? new Date().toISOString() : null,
      closed_by: closing ? (actor.kind === 'installer' ? 'installer' : 'office') : null,
      result_note: next === 'unfinished' ? note : (note || (next === 'planned' ? null : trip.result_note)),
    }, actor.userId)
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}
