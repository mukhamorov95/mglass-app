import { NextRequest, NextResponse } from 'next/server'
import { requireOwner } from '@/lib/apiAuth'
import { createClient } from '@/lib/supabase-server'
import { createServiceClient } from '@/lib/supabase-service'
import { SHADOW_VERDICTS } from '@/lib/avito/shadow'

// Теневой режим Ивана: черновики и оценки владельца. Только владелец.
export async function GET() {
  const guard = await requireOwner()
  if (guard instanceof NextResponse) return guard
  const svc = createServiceClient()
  const { data, error } = await svc.from('ivan_shadow_drafts')
    .select('id, lead_id, source, chat_type, client_text, draft, manager_reply, price_low, price_high, needs_human, verdict, verdict_note, created_at')
    .order('id', { ascending: false }).limit(200)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const rows = data ?? []
  const graded = rows.filter(r => r.verdict)
  const asIs = graded.filter(r => r.verdict === 'as_is').length
  return NextResponse.json({
    drafts: rows,
    stats: { total: rows.length, graded: graded.length, as_is_pct: graded.length ? Math.round(asIs / graded.length * 100) : null },
  })
}

export async function PATCH(req: NextRequest) {
  const guard = await requireOwner()
  if (guard instanceof NextResponse) return guard
  const { id, verdict, note } = await req.json().catch(() => ({})) as { id?: number; verdict?: string; note?: string }
  if (!Number.isInteger(id)) return NextResponse.json({ error: 'Нет id' }, { status: 400 })
  if (!SHADOW_VERDICTS.some(v => v.value === verdict)) return NextResponse.json({ error: 'Неизвестная оценка' }, { status: 400 })
  const { data: { user } } = await (await createClient()).auth.getUser()
  const { error } = await createServiceClient().from('ivan_shadow_drafts').update({
    verdict, verdict_note: note?.trim().slice(0, 500) || null,
    verdict_by: user?.email ?? null, verdict_at: new Date().toISOString(),
  }).eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
