import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { notifyAdmins } from '@/lib/telegram'
import { withCronRun } from '@/lib/cronRuns'
import { eventsFromIcs } from '@/lib/installations/ics'
import { syncInstallations, formatSyncReport, type SyncDb } from '@/lib/installations/gcalSync'
import type { GcalEventLike } from '@/lib/installations/gcalCard'

export const runtime = 'nodejs'
export const maxDuration = 120

// Выезды из календаря офиса → /installations (docs/installations/MONTAGE_ROUTE.md).
// GET — по приватной ссылке iCal из GCAL_ICS_URL (Календарь → Настройки календаря →
// «Секретный адрес в формате iCal»). Переменной нет — ответ это говорит прямо: молчащий
// крон с 503 в логе уже один раз стоил контура (Авито GLASMEN, DATA_AUDIT_D1.md).
// POST {events:[…]} — та же запись из выгрузки Calendar API, для разовой догрузки.

const today = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10)

function auth(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  return Boolean(secret) && req.headers.get('authorization') === `Bearer ${secret}`
}

async function run(req: NextRequest, events: GcalEventLike[], dry: boolean, quiet: boolean) {
  const db = createServiceClient() as unknown as SyncDb
  const report = await syncInstallations(db, events, { today: today(), dry })
  if (!dry && !quiet && (report.inserted || report.updated)) {
    await notifyAdmins(formatSyncReport(report)).catch(() => {})
  }
  return NextResponse.json({ ok: true, report })
}

export async function GET(req: NextRequest) {
  return withCronRun('gcal-installations', req, async () => {
    if (!auth(req)) return NextResponse.json({ error: 'forbidden' }, { status: 403 })
    const url = process.env.GCAL_ICS_URL
    const dry = new URL(req.url).searchParams.get('dry') === '1'
    if (!url) {
      return NextResponse.json({
        ok: false,
        reason: 'no_env',
        error: 'GCAL_ICS_URL не задан — приватная ссылка iCal календаря офиса. Выезды в приложение не попадают.',
      }, { status: 200 })
    }
    try {
      const r = await fetch(url, { cache: 'no-store' })
      if (!r.ok) throw new Error(`календарь ответил HTTP ${r.status}`)
      const text = await r.text()
      const events = eventsFromIcs(text)
      if (!events.length) throw new Error('в ссылке нет событий — проверьте адрес iCal')
      return await run(req, events, dry, false)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (!dry) await notifyAdmins(`🔧 <b>Монтажи из календаря</b>\n⚠️ Не прошло: ${msg}`).catch(() => {})
      return NextResponse.json({ ok: false, error: msg }, { status: 500 })
    }
  })
}

export async function POST(req: NextRequest) {
  if (!auth(req)) return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  const body = await req.json().catch(() => null) as { events?: GcalEventLike[]; dry?: boolean } | null
  const events = body?.events
  if (!Array.isArray(events) || !events.length) {
    return NextResponse.json({ error: 'нужен events: [] из выгрузки Calendar API' }, { status: 400 })
  }
  return run(req, events, body?.dry === true, true)
}
