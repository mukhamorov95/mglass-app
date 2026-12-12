import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { linkSiteLead } from '@/lib/configurator/leadDeal'
import { bodyToObject, parseEnvybox } from '@/lib/crm/envybox'

// Э1 розничной CRM: заявки Envybox приходят к нам, а не только в amoCRM. Адрес вебхука
// в кабинете Envybox: /api/intake/envybox?secret=<INTAKE_WEBHOOK_SECRET>.
// Пакет сначала целиком ложится в inbound_events, потом — строкой в site_leads, откуда
// крон crm-project разносит его клиенту в ленту. Пока секрет не задан — 503: приём
// не настроен, и открытого адреса для записи в базу без секрета не бывает.
export const runtime = 'nodejs'

export async function POST(req: Request) {
  const secret = process.env.INTAKE_WEBHOOK_SECRET
  if (!secret) return NextResponse.json({ error: 'not_configured' }, { status: 503 })
  const provided = new URL(req.url).searchParams.get('secret') ?? req.headers.get('x-webhook-secret')
  if (provided !== secret) return NextResponse.json({ error: 'forbidden' }, { status: 403 })

  const text = await req.text()
  const body = bodyToObject(req.headers.get('content-type'), text)
  const sb = createServiceClient()

  const { data: event, error: eventErr } = await sb.from('inbound_events')
    .insert({ provider: 'envybox', payload: body ?? { raw: text.slice(0, 10_000) } }).select('id').single()
  if (eventErr || !event) {
    console.error('[intake/envybox] inbound_events insert failed', eventErr?.message)
    return NextResponse.json({ error: 'storage_unavailable' }, { status: 503 })
  }

  const lead = parseEnvybox(body)
  let status: 'processed' | 'failed' = 'processed'
  let error: string | null = null
  if (!lead) {
    status = 'failed'; error = 'no_phone'
  } else {
    const { data: row, error: insErr } = await sb.from('site_leads').insert({ ...lead, crm_status: 'pending', crm_retry_at: new Date().toISOString() }).select('id').single()
    if (insErr || !row) { status = 'failed'; error = 'lead_not_saved' }
    else {
      try {
        if (!(await linkSiteLead(sb, row.id, lead)).ready) { status = 'failed'; error = 'crm_pending_retry' }
      }
      catch { status = 'failed'; error = 'deal_not_linked' }
    }
  }
  await sb.from('inbound_events').update({ status, error, processed_at: new Date().toISOString() }).eq('id', event.id)
  // Пакет в журнале: даже неразобранную заявку поднимем оттуда, поэтому провайдеру — 200.
  return NextResponse.json({ ok: true })
}
