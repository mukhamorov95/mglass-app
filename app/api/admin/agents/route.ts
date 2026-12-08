import { NextResponse } from 'next/server'
import { requireOwner } from '@/lib/apiAuth'
import { loadAgentCards } from '@/lib/agents/load'

export const dynamic = 'force-dynamic'

// Список агентов со статусом для /admin/agents. Только владелец.
export async function GET() {
  const guard = await requireOwner()
  if (guard instanceof NextResponse) return guard
  try {
    return NextResponse.json({ ok: true, agents: await loadAgentCards() })
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
