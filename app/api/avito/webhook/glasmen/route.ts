import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { parseAvitoEvent, type AvitoWebhookBody } from '@/lib/b2b/avitoInquiry'
import { glasmenUserId } from '@/lib/avito/glasmen'
import { applyInquiryMessage } from '@/lib/b2b/avitoInquiryApply'
import { webhookGate } from '@/lib/avito/webhookGate'

export const dynamic = 'force-dynamic'

// Вебхук мессенджера кабинета GLASMEN (производство). Чат клиента → входящая заявка B2B
// (b2b_inquiries), уведомление в Telegram. В AmoCRM ничего не уходит (решение владельца 05.10),
// бота нет — отвечает человек; наш ответ в чате отмечает заявку отвеченной.
//
// Путь под /api/avito/webhook — он в белом списке middleware. Пишет service-role'ом, поэтому
// ворота здесь свои: без AVITO_GLASMEN_WEBHOOK_SECRET и AVITO_GLASMEN_USER_ID маршрут закрыт
// (а не открыт, как бывает с «если секрет задан»).
//
// Сама работа с заявкой — в lib/b2b/avitoInquiryApply.ts: тот же код применяет сообщения,
// которые приносит агент-опросчик (api/cron/avito-glasmen-sync). Две копии этой логики
// разошлись бы на первой же правке.

export async function POST(req: NextRequest) {
  const secret = process.env.AVITO_GLASMEN_WEBHOOK_SECRET
  const ownUserId = glasmenUserId()
  if (!ownUserId) return NextResponse.json({ error: 'not configured' }, { status: 503 })
  const denied = webhookGate(secret, req.nextUrl.searchParams.get('key'))
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status })

  const body = await req.json().catch(() => null) as AvitoWebhookBody | null
  const ev = parseAvitoEvent(body, ownUserId)
  if (ev.kind === 'skip') return NextResponse.json({ ok: true, skipped: ev.reason })

  const svc = createServiceClient()
  const r = await applyInquiryMessage(svc, ev)

  switch (r.kind) {
    case 'duplicate':  return NextResponse.json({ ok: true, duplicate: true })
    case 'out':        return NextResponse.json({ ok: true, out: r.marked })
    case 'reopened':   return NextResponse.json({ ok: true, inquiry: r.id, reopened: true })
    case 'touched':    return NextResponse.json({ ok: true, inquiry: r.id, reopened: false })
    case 'raced':      return NextResponse.json({ ok: true, raced: true })
    case 'created':    return NextResponse.json({ ok: true, inquiry: r.id, created: true, triage: r.tier })
    case 'db-error':
      console.error('[avito-glasmen]', r.message)
      return NextResponse.json({ error: 'db' }, { status: 500 })
  }
}
