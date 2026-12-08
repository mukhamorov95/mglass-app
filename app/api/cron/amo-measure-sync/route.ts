import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { withCronRun } from '@/lib/cronRuns'
import { sendMessage } from '@/lib/telegram'
import { appUrl } from '@/lib/appUrl'
import { escHtml } from '@/lib/measure/tomorrow'
import { syncMeasuresFromAmo } from '@/lib/measure/amoSyncRun'

export const runtime = 'nodejs'
export const maxDuration = 300

// Каждые 10 минут: этапы «Замер назначен» / «Замер проведён» / отказ в amo → заявки на
// замер в приложении (правила — lib/measure/amoSync.ts). В AmoCRM ничего не пишется.
// По новой заявке замерщикам приходит сообщение в Telegram.
//   ?days=N — окно событий (по умолчанию 1 сутки, при первом запуске 30; до 60)
//   ?dry=1  — только посчитать, ничего не записывать и не отправлять

export async function GET(req: NextRequest) {
  return withCronRun('amo-measure-sync', req, async () => {
    if (!process.env.CRON_SECRET || req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const sp = req.nextUrl.searchParams
    const dry = sp.get('dry') === '1'
    const svc = createServiceClient()
    // Первый запуск (заявок из amo ещё нет) — догружаем 30 дней, чтобы прошлые замеры
    // попали в статистику замерщика; дальше — сутки с запасом.
    const { count, error: cntErr } = await svc.from('measure_requests').select('id', { count: 'exact', head: true }).not('amo_lead_id', 'is', null)
    if (cntErr) return NextResponse.json({ ok: false, error: `Заявки на замер не прочитаны: ${cntErr.message}` }, { status: 500 })
    const days = Math.min(60, Math.max(0.1, Number(sp.get('days')) || (count ? 1 : 30)))
    const report = await syncMeasuresFromAmo(svc, { days, dry })

    if (!dry && report.fresh.length) {
      const { data: ms } = await svc.from('users').select('id').eq('role', 'measurer').eq('active', true)
      const ids = (ms ?? []).map(m => m.id as string)
      const { data: tg } = ids.length
        ? await svc.from('telegram_users').select('telegram_id').in('user_id', ids)
        : { data: [] as { telegram_id: number | null }[] }
      const lines = report.fresh.map(f =>
        `• ${escHtml(f.client)}${f.address ? ` — ${escHtml(f.address)}` : ' — адрес уточнить'}${f.manager ? ` (менеджер ${escHtml(f.manager)})` : ''}`)
      const text = `📏 Новые заявки на замер (из amo):\n${lines.join('\n')}\n\nВзять и назначить время: ${appUrl('/measurer-cabinet')}`
      for (const r of tg ?? []) if (r.telegram_id) await sendMessage(Number(r.telegram_id), text).catch(() => {})
    }
    return NextResponse.json(report)
  })
}
