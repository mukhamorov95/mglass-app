import { NextResponse } from 'next/server'
import { requireOwner } from '@/lib/apiAuth'
import { loadAgentDetail } from '@/lib/agents/load'
import { AGENT_BY_KEY } from '@/lib/agents/registry'
import { createServiceClient } from '@/lib/supabase-service'

export const dynamic = 'force-dynamic'

// Карточка агента: статус, сделанное сегодня, план. Только владелец.
export async function GET(_req: Request, { params }: { params: Promise<{ key: string }> }) {
  const guard = await requireOwner()
  if (guard instanceof NextResponse) return guard
  const { key } = await params
  const detail = await loadAgentDetail(key)
  if (!detail) return NextResponse.json({ ok: false, error: 'Нет такого агента' }, { status: 404 })
  return NextResponse.json({ ok: true, agent: detail })
}

// Вкл/выкл фонового агента. Раньше переключатель писал в agent_settings прямо из
// браузера — теперь только через сервер и только владельцем.
export async function PATCH(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const guard = await requireOwner()
  if (guard instanceof NextResponse) return guard
  const { key } = await params
  const def = AGENT_BY_KEY[key]
  if (!def || def.kind !== 'background' || def.status !== 'agent_settings') {
    return NextResponse.json({ ok: false, error: 'Этого агента нельзя включать и выключать здесь' }, { status: 400 })
  }
  const body = await req.json().catch(() => null) as { enabled?: unknown } | null
  if (typeof body?.enabled !== 'boolean') return NextResponse.json({ ok: false, error: 'enabled: boolean' }, { status: 400 })
  const { error } = await createServiceClient().from('agent_settings')
    .update({ enabled: body.enabled, updated_at: new Date().toISOString() }).eq('agent_key', key)
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
