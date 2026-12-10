import { NextResponse } from 'next/server'
import { requireCrmActor, guardContact } from '@/lib/crm/crmActor'
import { createServiceClient } from '@/lib/supabase-service'

// Квалификация Ивана по клиенту «Входящих» (тень, клиенту ничего не уходит). Только чтение.
export async function GET(_req: Request, { params }: { params: Promise<{ contactId: string }> }) {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor
  const id = Number((await params).contactId)
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Неверный клиент' }, { status: 400 })
  const hidden = await guardContact(actor, id)
  if (hidden) return hidden
  const { data, error } = await createServiceClient().from('ivan_qualifications')
    .select('based_on_at, messages_used, product, sizes, city, phone, heat, readiness, core_done, core_total, reason, missing, draft, handoff_note, handoff_deal_id, handoff_inquiry_id, needs_human, disqualified, updated_at')
    .eq('contact_id', id).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ qual: data ?? null })
}
