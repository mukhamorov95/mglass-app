import { NextResponse } from 'next/server'
import { requireDealActor, type DealActor } from '@/lib/b2c/dealScope'
import { createServiceClient } from '@/lib/supabase-service'

// Кто работает в розничной CRM и кого он видит. Одно правило на «Входящие», «Сегодня», воронку:
// владелец, РОП (commercial) и менеджер с «видит всех» — всех клиентов; менеджер — только тех,
// за кем закреплён (contacts.owner_user_id: из amo, вручную или автораспределением).
export type CrmActor = DealActor & { amoUserId: number | null }

export async function requireCrmActor(): Promise<CrmActor | NextResponse> {
  const actor = await requireDealActor()
  if (actor instanceof NextResponse) return actor
  const { data } = await createServiceClient().from('users').select('amo_user_id').eq('id', actor.userId).maybeSingle()
  return { ...actor, amoUserId: (data as { amo_user_id: number | null } | null)?.amo_user_id ?? null }
}

// Чужой клиент для менеджера — 404, а не 403: не подтверждаем, что такой клиент есть.
export async function guardContact(actor: CrmActor, contactId: number): Promise<NextResponse | null> {
  if (actor.seeAll) return null
  const { data, error } = await createServiceClient().from('contacts').select('owner_user_id').eq('id', contactId).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if ((data as { owner_user_id: string | null } | null)?.owner_user_id !== actor.userId) {
    return NextResponse.json({ error: 'Клиент не найден' }, { status: 404 })
  }
  return null
}

export function requireSeeAll(actor: CrmActor): NextResponse | null {
  return actor.seeAll ? null : NextResponse.json({ error: 'Только для руководителя' }, { status: 403 })
}
