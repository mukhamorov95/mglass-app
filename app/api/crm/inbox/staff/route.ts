import { NextResponse } from 'next/server'
import { requireCrmActor, requireSeeAll } from '@/lib/crm/crmActor'
import { createServiceClient } from '@/lib/supabase-service'

// Кому можно закрепить клиента во «Входящих»: активные менеджеры по продажам и коммерческий.
export async function GET() {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor
  const denied = requireSeeAll(actor)
  if (denied) return denied
  const sb = createServiceClient()
  const { data, error } = await sb.from('users').select('id, name')
    .in('role', ['manager', 'commercial']).or('active.is.null,active.eq.true').order('name')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const staff = ((data ?? []) as { id: string; name: string | null }[]).filter(u => u.name?.trim())
  return NextResponse.json({ staff })
}
