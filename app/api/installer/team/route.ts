import { NextRequest, NextResponse } from 'next/server'
import { getInstallerActor, installersTable, installerUsers, listCrews, listInstallers, loadTrips } from '@/lib/installations/installerServer'
import { addDays, mskToday, normName, tripPeople } from '@/lib/installations/installers'

// Справочник монтажников: кто это, какими именами его пишут в карточках, какая учётка.
// Смотрят владелец и логист, правит только владелец (привязка учётки = доступ к адресам клиентов).

export async function GET() {
  const actor = await getInstallerActor()
  if (actor instanceof NextResponse) return actor
  if (actor.kind !== 'office') return NextResponse.json({ error: 'Доступ запрещён' }, { status: 403 })
  try {
    const today = mskToday()
    const [installers, users, crews, trips] = await Promise.all([listInstallers(), installerUsers(), listCrews(), loadTrips(addDays(today, -90), addDays(today, 30))])
    // Имена из карточек, которых нет ни у одного монтажника: их выезды никому не видны.
    const known = new Set(installers.filter(i => i.active).flatMap(i => [i.name, ...i.aliases]).map(normName))
    const unknown: Record<string, number> = {}
    for (const t of trips) {
      if (t.status === 'canceled') continue
      for (const p of tripPeople(t)) if (!known.has(p)) unknown[p] = (unknown[p] ?? 0) + 1
    }
    const unmatched = Object.entries(unknown).map(([name, trips]) => ({ name, trips })).sort((a, b) => b.trips - a.trips)
    return NextResponse.json({ installers, users, crews, unmatched, canEdit: actor.owner })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

type Body = { id?: number; crew_id?: number | null; name?: string; aliases?: string[] | string; user_id?: string | null; phone?: string | null; photo_url?: string | null; active?: boolean }

function clean(b: Body) {
  const row: Record<string, unknown> = {}
  if (typeof b.name === 'string') row.name = b.name.trim().slice(0, 60)
  if (b.aliases !== undefined) {
    const list = Array.isArray(b.aliases) ? b.aliases : String(b.aliases).split(',')
    row.aliases = [...new Set(list.map(s => String(s).trim()).filter(Boolean))].slice(0, 10)
  }
  if (b.user_id !== undefined) row.user_id = b.user_id || null
  if (b.phone !== undefined) row.phone = b.phone?.trim() || null
  if (b.photo_url !== undefined) {
    const u = b.photo_url?.trim() || null
    if (u && !/^https:\/\//.test(u)) throw new Error('Фото — ссылка https://')
    row.photo_url = u
  }
  if (typeof b.active === 'boolean') row.active = b.active
  if (b.crew_id !== undefined) row.crew_id = b.crew_id ? Number(b.crew_id) : null
  return row
}

async function ownerGuard() {
  const actor = await getInstallerActor()
  if (actor instanceof NextResponse) return actor
  if (actor.kind !== 'office' || !actor.owner) return NextResponse.json({ error: 'Править справочник может только владелец' }, { status: 403 })
  return actor
}

export async function POST(req: NextRequest) {
  const g = await ownerGuard()
  if (g instanceof NextResponse) return g
  try {
    const row = clean(await req.json())
    if (!row.name) return NextResponse.json({ error: 'Имя обязательно' }, { status: 400 })
    if (!row.aliases || !(row.aliases as string[]).length) row.aliases = [row.name]
    const { data, error } = await installersTable().insert(row).select('*').single()
    if (error) throw new Error(error.message)
    return NextResponse.json(data)
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 })
  }
}

export async function PATCH(req: NextRequest) {
  const g = await ownerGuard()
  if (g instanceof NextResponse) return g
  try {
    const body = await req.json() as Body
    if (!body.id) return NextResponse.json({ error: 'Нет id' }, { status: 400 })
    const { error } = await installersTable().update(clean(body)).eq('id', body.id)
    if (error) throw new Error(error.message.includes('installers_user_id_key') ? 'Эта учётка уже привязана к другому монтажнику' : error.message)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 })
  }
}
