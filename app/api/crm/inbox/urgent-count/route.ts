import { NextResponse } from 'next/server'
import { requireDealActor } from '@/lib/b2c/dealScope'
import { loadInboxPeople } from '@/lib/crm/clientSignals'
import { SOFT_LIMIT_MIN, workMinutesBetween } from '@/lib/crm/responseTimer'
import { createServiceClient } from '@/lib/supabase-service'

// Счётчик «Входящих» не зависит от сделок, задач и напоминаний дня.
export async function GET() {
  const actor = await requireDealActor()
  if (actor instanceof NextResponse) return actor

  const now = new Date()
  try {
    // Те же окно, лимит и состояние контакта, что и у «Сегодня».
    const people = await loadInboxPeople(createServiceClient(), now.getTime())
    const count = people.filter(p => {
      if (!actor.seeAll && p.owner !== actor.userId) return false
      return p.state === 'missed' || (p.state === 'waiting' && !!p.waiting_since
        && workMinutesBetween(new Date(p.waiting_since), now) >= SOFT_LIMIT_MIN)
    }).length
    return NextResponse.json({ count }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
