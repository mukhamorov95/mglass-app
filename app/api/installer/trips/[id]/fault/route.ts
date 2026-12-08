import { NextRequest, NextResponse } from 'next/server'
import { getInstallerActor, loadTrip, updateTrip } from '@/lib/installations/installerServer'
import { faultProblem } from '@/lib/installations/faults'

// Причина доделки или рекламации: ставит офис (владелец, логист), не монтажник —
// иначе бригада сама решает, чья вина. Тело: { cause: 'measure'|'production'|'install'|'other', note? }.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getInstallerActor()
  if (actor instanceof NextResponse) return actor
  if (actor.kind !== 'office') return NextResponse.json({ error: 'Причину ставит офис' }, { status: 403 })
  const id = Number((await params).id)
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Нет такого выезда' }, { status: 404 })

  const body = await req.json().catch(() => ({})) as { cause?: unknown; note?: unknown }
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : ''
  const trip = await loadTrip(id)
  if (!trip) return NextResponse.json({ error: 'Нет такого выезда' }, { status: 404 })
  if (trip.kind !== 'rework' && trip.kind !== 'claim') return NextResponse.json({ error: 'Причина нужна только доделке и рекламации' }, { status: 400 })
  const problem = faultProblem(trip.kind, body.cause, note)
  if (problem) return NextResponse.json({ error: problem }, { status: 400 })
  try {
    await updateTrip(id, { fault_cause: body.cause, fault_note: note || null }, actor.userId)
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}
