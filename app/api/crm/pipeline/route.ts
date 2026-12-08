import { NextResponse } from 'next/server'
import { requireCrmActor } from '@/lib/crm/crmActor'
import { buildSalesBoard, fetchAmoSnapshot, type AmoSnapshot } from '@/lib/crm/pipelineFetch'
import { loadAmoSnapshot, saveAmoSnapshot } from '@/lib/crm/amoSnapshotStore'

// Воронка «Продажи»: сделки amo (только GET) + сделки приложения. Владелец и РОП видят всех,
// менеджер — только свои (lib/crm/crmActor.ts).
export const runtime = 'nodejs'
export const maxDuration = 60

// Сделки amo берутся из сохранённого снимка (crm_amo_snapshots) — это точка отсчёта CRM,
// вход в воронку в amo не ходит. Снимок обновляется только по «Обновить из amo» владельца/РОП
// (?fresh=1) или один раз, если его ещё нет. Сделки приложения читаются на каждый запрос.
// В памяти инстанса держим прочитанный снимок, чтобы не дёргать базу на каждый клик.
const MEMO_MS = 60_000
let memo: { snap: AmoSnapshot; readAt: number } | null = null
let pulling: Promise<AmoSnapshot> | null = null

function pullFromAmo(by: string): Promise<AmoSnapshot> {
  pulling ??= fetchAmoSnapshot()
    .then(async s => { await saveAmoSnapshot('pipeline', s, s.at, by); memo = { snap: s, readAt: Date.now() }; return s })
    .finally(() => { pulling = null })
  return pulling
}

async function storedSnapshot(by: string): Promise<AmoSnapshot> {
  if (memo && Date.now() - memo.readAt < MEMO_MS) return memo.snap
  const row = await loadAmoSnapshot<AmoSnapshot>('pipeline')
  if (!row) return pullFromAmo(by)   // первый запуск: снимка ещё нет
  memo = { snap: { ...row.data, at: row.takenAt }, readAt: Date.now() }
  return memo.snap
}

export async function GET(req: Request) {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor
  // Тянуть из amo заново может только тот, кто видит всю воронку; остальным «Обновить» — перечитать.
  const fresh = new URL(req.url).searchParams.get('fresh') === '1' && actor.seeAll
  try {
    const use = fresh ? await pullFromAmo(actor.userId) : await storedSnapshot(actor.userId)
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
