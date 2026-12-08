import { NextResponse } from 'next/server'
import { requireCrmActor } from '@/lib/crm/crmActor'
import { createServiceClient } from '@/lib/supabase-service'
import { loadInboxPeople } from '@/lib/crm/clientSignals'

// Метки на карточках воронки: телефон (10 цифр) → клиент во «Входящих» и его состояние.
// Окно 30 дней: клиент, писавший раньше, открывается из воронки как сделка amo, без метки.
export async function GET() {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor
  const now = Date.now()
  try {
    const people = await loadInboxPeople(createServiceClient(), now, 30, 1000)
    const byPhone: Record<string, { c: number; n: string | null; s: 'missed' | 'waiting' | 'ball' | null; since: string | null; repeat: boolean; at: string }> = {}
    for (const p of people) {
      if (!actor.seeAll && p.owner !== actor.userId) continue
      const s = p.state === 'missed' || p.state === 'waiting' ? p.state : p.ball ? 'ball' : null
      for (const ph of p.phones) byPhone[ph] ??= { c: p.contact_id, n: p.name, s, since: p.waiting_since, repeat: !!p.last_reply_at, at: p.last_at }
    }
    return NextResponse.json({ byPhone, at: new Date(now).toISOString() })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
