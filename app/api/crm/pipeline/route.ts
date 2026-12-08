import { NextResponse } from 'next/server'
import { isOwnerRole } from '@/lib/getRole'
import { inAppLeadUrl } from '@/lib/crm/pipelineBoard'
import { readSnapshot, snapshotAt, writeSnapshot } from '@/lib/crm/snapshots'
import { requireCrmActor } from '@/lib/crm/crmActor'
import { buildSalesBoard, fetchAmoSnapshot, type AmoSnapshot } from '@/lib/crm/pipelineFetch'

// Воронка «Продажи»: сделки amo (только GET) + сделки приложения. Владелец и РОП видят всех,
// менеджер — только свои (lib/crm/crmActor.ts).
export const runtime = 'nodejs'
export const maxDuration = 60

// Точка отсчёта (08.12, решение владельца): amo не опрашиваем при каждом входе. Снимок воронки amo
// лежит в базе (crm_snapshots) и читается оттуда; из amo его пересобирает только владелец кнопкой
// «Обновить» (?fresh=1) или первый запрос, если снимка ещё нет. Сделки приложения читаются всегда свежими.
const KEY = 'amo_pipeline'
let snap: AmoSnapshot | null = null
let refreshing: Promise<AmoSnapshot> | null = null

function pullFromAmo(): Promise<AmoSnapshot> {
  refreshing ??= fetchAmoSnapshot()
    .then(async s => { await writeSnapshot(KEY, s, s.at); snap = s; return s })
    .finally(() => { refreshing = null })
  return refreshing
}

async function current(): Promise<AmoSnapshot> {
  if (snap && (await snapshotAt(KEY)) === snap.at) return snap
  const saved = await readSnapshot<AmoSnapshot>(KEY)
  if (saved) { snap = { ...saved.data, cards: saved.data.cards.map(c => ({ ...c, url: inAppLeadUrl(c.url) ?? c.url })), at: saved.at }; return snap }
  return pullFromAmo()
}

export async function GET(req: Request) {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor
  const fresh = new URL(req.url).searchParams.get('fresh') === '1' && isOwnerRole(actor.role)
  try {
    const use = fresh ? await pullFromAmo() : await current()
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
    return NextResponse.json({ ...board, me, seeAll: actor.seeAll, amoAt: new Date(use.at).toISOString(), canPullAmo: isOwnerRole(actor.role) })
  } catch (e) {
    return NextResponse.json({ error: `Воронка не собралась: ${(e as Error).message.slice(0, 200)}` }, { status: 502 })
  }
}
