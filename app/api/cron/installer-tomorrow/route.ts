import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { notifyAdmins, sendMessage } from '@/lib/telegram'
import { withCronRun } from '@/lib/cronRuns'
import { appUrl } from '@/lib/appUrl'
import { listInstallers, loadTrips, tripsOf } from '@/lib/installations/installerServer'
import { addDays, belongsTo, isHanging, mskToday } from '@/lib/installations/installers'
import { officeText, tomorrowText, type TomorrowReport } from '@/lib/installations/tomorrowMessage'

export const runtime = 'nodejs'
export const maxDuration = 60

// 18:00 МСК: каждому монтажнику — его выезды на завтра в Telegram, офису — сводка, кому
// ушло, кому нет, и выезды без людей (docs/installations/INSTALLER_CABINET.md, К5).
// Раньше задание писали руками каждый вечер. ?dry=1 — показать тексты, ничего не слать.

function auth(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  return Boolean(secret) && req.headers.get('authorization') === `Bearer ${secret}`
}

export async function GET(req: NextRequest) {
  return withCronRun('installer-tomorrow', req, async () => {
    if (!auth(req)) return NextResponse.json({ error: 'forbidden' }, { status: 403 })
    const dry = new URL(req.url).searchParams.get('dry') === '1'
    const today = mskToday()
    const tomorrow = addDays(today, 1)

    const [installers, trips] = await Promise.all([listInstallers(), loadTrips(addDays(today, -90), tomorrow)])
    const active = installers.filter(i => i.active)
    const tomorrowTrips = trips.filter(t => t.scheduled_date === tomorrow && t.status !== 'canceled')
    if (!tomorrowTrips.length) return NextResponse.json({ ok: true, tomorrow, trips: 0 })

    const userIds = active.map(i => i.user_id).filter((x): x is string => Boolean(x))
    const { data: tg } = userIds.length
      ? await createServiceClient().from('telegram_users').select('telegram_id, user_id').in('user_id', userIds)
      : { data: [] as { telegram_id: number; user_id: string }[] }

    const report: TomorrowReport = { sent: [], noTelegram: [], orphans: [] }
    const preview: { name: string; text: string }[] = []
    for (const inst of active) {
      const mine = tripsOf(tomorrowTrips, inst)
      if (!mine.length) continue
      const hanging = tripsOf(trips, inst).filter(t => isHanging(t, today)).length
      const text = tomorrowText(inst.name, tomorrow, mine, hanging, appUrl('/installer'))
      const chats = (tg ?? []).filter(r => r.user_id === inst.user_id).map(r => Number(r.telegram_id))
      if (dry) { preview.push({ name: inst.name, text }); (chats.length ? report.sent : report.noTelegram).push({ name: inst.name, trips: mine.length }); continue }
      let ok = false
      for (const chat of chats) {
        const r = await sendMessage(chat, text).catch(() => null) as { ok?: boolean } | null
        ok = ok || Boolean(r?.ok)
      }
      ;(ok ? report.sent : report.noTelegram).push({ name: inst.name, trips: mine.length })
    }
    report.orphans = tomorrowTrips.filter(t => !active.some(i => belongsTo(t, i)))

    const office = officeText(tomorrow, report)
    if (!dry) await notifyAdmins(office).catch(() => {})
    return NextResponse.json({ ok: true, tomorrow, trips: tomorrowTrips.length, report: { sent: report.sent, noTelegram: report.noTelegram, orphans: report.orphans.map(t => t.order_no) }, ...(dry ? { preview, office } : {}) })
  })
}
