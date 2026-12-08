import { NextResponse } from 'next/server'
import { requireCrmActor, guardContact } from '@/lib/crm/crmActor'
import { createServiceClient } from '@/lib/supabase-service'
import { amoDealsByPhones } from '@/lib/crm/amoLinkFetch'

// Сделки клиента в amoCRM для карточки во «Входящих»: этап, ответственный, сумма, ссылка.
// Только чтение amo (GET), запрашивается один раз при открытии клиента, не в цикле обновления.
export async function GET(_req: Request, { params }: { params: Promise<{ contactId: string }> }) {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor
  const id = Number((await params).contactId)
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Неверный клиент' }, { status: 400 })
  const hidden = await guardContact(actor, id)
  if (hidden) return hidden

  const sb = createServiceClient()
  const { data: chans, error } = await sb.from('contact_channels').select('value').eq('contact_id', id).eq('kind', 'phone')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const phones = ((chans ?? []) as { value: string }[]).map(c => c.value)
  if (phones.length === 0) return NextResponse.json({ noPhone: true, deals: [] })

  try {
    const found = await amoDealsByPhones(phones)
    return NextResponse.json({ noPhone: false, amoContactId: found.amoContactId, amoContactName: found.amoContactName, amoEmail: found.amoEmail, deals: found.deals })
  } catch (e) {
    return NextResponse.json({ error: `amoCRM не ответил: ${e instanceof Error ? e.message : String(e)}` }, { status: 502 })
  }
}
