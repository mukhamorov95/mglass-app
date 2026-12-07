import { after, NextResponse } from 'next/server'
import { requireOwner } from '@/lib/apiAuth'
import { getSessionUser } from '@/lib/getRole'
import { createServiceClient } from '@/lib/supabase-service'
import { buildSalesBoard, fetchAmoSnapshot, type AmoSnapshot } from '@/lib/crm/pipelineFetch'

// Воронка «Продажи»: сделки amo (только GET) + сделки приложения. Пилот — только владелец
// (admin, ceo): карточки всех менеджеров, изоляция менеджеров появится вместе с доступом (Р8).
export const runtime = 'nodejs'
export const maxDuration = 60

// Снимок amo собирается 8–20 с. Свежий (до минуты) отдаём как есть; постарше, но не старше
// STALE_MS — отдаём сразу и обновляем в фоне; ещё старше или «Обновить» — ждём amo.
// Сделки приложения в кэш не входят: их читают на каждый запрос.
const FRESH_MS = 60_000
const STALE_MS = 15 * 60_000
let snap: AmoSnapshot | null = null
let refreshing: Promise<AmoSnapshot> | null = null

function refresh(): Promise<AmoSnapshot> {
  refreshing ??= fetchAmoSnapshot().then(s => { snap = s; return s }).finally(() => { refreshing = null })
  return refreshing
}

export async function GET(req: Request) {
  const guard = await requireOwner()
  if (guard instanceof NextResponse) return guard
  const fresh = new URL(req.url).searchParams.get('fresh') === '1'
  try {
    const age = snap ? Date.now() - snap.at : Infinity
    let use: AmoSnapshot
    if (!fresh && snap && age < FRESH_MS) use = snap
    else if (!fresh && snap && age < STALE_MS) { use = snap; after(() => refresh().then(() => undefined, () => undefined)) }
    else use = await refresh()
    // «Только мои»: сделки amo — по id пользователя amo, сделки приложения — по uuid.
    const user = await getSessionUser()
    const { data: prof } = user ? await createServiceClient().from('users').select('amo_user_id').eq('id', user.id).maybeSingle() : { data: null }
    const me = { uuid: user?.id ?? null, amoId: (prof as { amo_user_id: number | null } | null)?.amo_user_id ?? null }
    return NextResponse.json({ ...(await buildSalesBoard(use)), me })
  } catch (e) {
    return NextResponse.json({ error: `Воронка не собралась: ${(e as Error).message.slice(0, 200)}` }, { status: 502 })
  }
}
