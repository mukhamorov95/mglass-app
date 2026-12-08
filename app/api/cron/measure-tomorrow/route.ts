import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { notifyAdmins, sendMessage } from '@/lib/telegram'
import { withCronRun } from '@/lib/cronRuns'
import { appUrl } from '@/lib/appUrl'
import { dayRouteUrl } from '@/lib/measure/message'
import { addDays } from '@/lib/measure/slots'
import { loadBookings, loadMeasurers, type MeasureRequestRow } from '@/lib/measure/server'
import { buildTomorrowMessage, escHtml } from '@/lib/measure/tomorrow'
import { mskToday } from '@/lib/team-stats/period'

export const runtime = 'nodejs'
export const maxDuration = 60

// Каждый вечер в 19:00 по Москве: каждому замерщику — его замеры на завтра в Telegram
// (раньше это писали руками). Владельцу — короткий отчёт: кому ушло, кто не привязан
// к боту. ?dry=1 — только посчитать, ничего не отправлять. ?date=YYYY-MM-DD — другой день.

export async function GET(req: NextRequest) {
  return withCronRun('measure-tomorrow', req, async () => {
    if (!process.env.CRON_SECRET || req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const sp = req.nextUrl.searchParams
    const dry = sp.get('dry') === '1'
    const asked = sp.get('date') ?? ''
    const date = /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : addDays(mskToday(), 1)

    const svc = createServiceClient()
    const [measurers, bookings] = await Promise.all([loadMeasurers(svc), loadBookings(svc, date, date)])
    const active = bookings.filter(b => b.status === 'scheduled' || b.status === 'issue') as MeasureRequestRow[]

    const ids = measurers.map(m => m.id)
    const tg = new Map<string, number>()
    if (ids.length) {
      const { data, error } = await svc.from('telegram_users').select('telegram_id, user_id').in('user_id', ids)
      if (error) return NextResponse.json({ ok: false, error: `telegram_users: ${error.message}` }, { status: 500 })
      for (const r of data ?? []) if (r.user_id && r.telegram_id) tg.set(r.user_id as string, Number(r.telegram_id))
    }

    const cabinet = appUrl('/measurer-cabinet')
    const report: { name: string; count: number; sent: boolean; reason?: string }[] = []
    for (const m of measurers) {
      const rows = active.filter(r => r.measurer_id === m.id && r.scheduled_at)
      if (!rows.length) continue
      const chat = tg.get(m.id)
      if (!chat) { report.push({ name: m.name, count: rows.length, sent: false, reason: 'не привязан к боту' }); continue }
      const text = buildTomorrowMessage({
        name: m.name,
        rows: rows.map(r => ({ ...r, scheduled_at: r.scheduled_at! })),
        routeUrl: dayRouteUrl(rows.sort((a, b) => a.scheduled_at!.localeCompare(b.scheduled_at!)).map(r => r.address)),
        cabinetUrl: cabinet,
      })
      if (dry) { report.push({ name: m.name, count: rows.length, sent: false, reason: 'пробный прогон' }); continue }
      const res = await sendMessage(chat, text).catch((e: Error) => ({ ok: false, description: e.message })) as { ok?: boolean; description?: string }
      report.push({ name: m.name, count: rows.length, sent: !!res?.ok, reason: res?.ok ? undefined : res?.description ?? 'Telegram не принял' })
    }

    // Пул без замерщика на завтра не попадает (времени нет) — но владельцу важно знать,
    // что замеры на завтра есть только у тех, кто в отчёте.
    if (!dry && report.length) {
      const lines = report.map(r => `${r.sent ? '✅' : '⚠️'} ${escHtml(r.name)} — ${r.count}${r.sent ? '' : ` (${escHtml(r.reason ?? '')})`}`)
      await notifyAdmins(`📏 Задания замерщикам на завтра (${date}):\n${lines.join('\n')}`).catch(() => {})
    }
    return NextResponse.json({ ok: true, date, dry, report })
  })
}
