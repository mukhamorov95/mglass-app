import { after, NextResponse } from 'next/server'
import { requireCrmActor } from '@/lib/crm/crmActor'
import { buildSalesBoard, fetchAmoSnapshot, type AmoSnapshot } from '@/lib/crm/pipelineFetch'

// Воронка «Продажи»: сделки amo (только GET) + сделки приложения. Владелец и РОП видят всех,
// менеджер — только свои (lib/crm/crmActor.ts).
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
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor
  const fresh = new URL(req.url).searchParams.get('fresh') === '1'
  try {
    const age = snap ? Date.now() - snap.at : Infinity
    let use: AmoSnapshot
    if (!fresh && snap && age < FRESH_MS) use = snap
    else if (!fresh && snap && age < STALE_MS) { use = snap; after(() => refresh().then(() => undefined, () => undefined)) }
    else use = await refresh()
    // «Только мои»: сделки amo — по id пользователя amo, сделки приложения — по uuid.
    const me = { uuid: actor.userId, amoId: actor.amoUserId }
    const board = await buildSalesBoard(use)
    // Менеджер видит только свои сделки: amo — где он ответственный, приложения — где ответственный или автор.
    if (!actor.seeAll) {
      board.columns = board.columns.map(col => ({
        ...col,
        cards: col.cards.filter(c => c.origin === 'app'
          ? c.responsibleUuid === actor.userId || c.createdByUuid === actor.userId
          : me.amoId != null && c.responsibleId === me.amoId),
      }))
    }
    return NextResponse.json({ ...board, me, seeAll: actor.seeAll })
  } catch (e) {
    return NextResponse.json({ error: `Воронка не собралась: ${(e as Error).message.slice(0, 200)}` }, { status: 502 })
  }
}
