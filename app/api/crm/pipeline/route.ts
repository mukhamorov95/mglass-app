import { NextResponse } from 'next/server'
import { requireOwner } from '@/lib/apiAuth'
import { fetchSalesBoard, type Board } from '@/lib/crm/pipelineFetch'

// Р1: воронка «Продажи» из amo (только GET). Пилот — только владелец (admin, ceo):
// карточки всех менеджеров, а изоляция менеджеров появится вместе с доступом (Р8).
export const runtime = 'nodejs'
export const maxDuration = 60

// amo пускает 7 запросов в секунду; доска — ~6 запросов. Минута кэша не даёт
// повторным открытиям бить в amo и почти не старит картину.
const TTL_MS = 60_000
let cache: { at: number; board: Board } | null = null

export async function GET(req: Request) {
  const guard = await requireOwner()
  if (guard instanceof NextResponse) return guard
  const fresh = new URL(req.url).searchParams.get('fresh') === '1'
  if (!fresh && cache && Date.now() - cache.at < TTL_MS) return NextResponse.json(cache.board)
  try {
    const board = await fetchSalesBoard()
    cache = { at: Date.now(), board }
    return NextResponse.json(board)
  } catch (e) {
    return NextResponse.json({ error: `amo не ответил: ${(e as Error).message.slice(0, 200)}` }, { status: 502 })
  }
}
