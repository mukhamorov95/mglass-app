import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { withCronRun } from '@/lib/cronRuns'
import { SOURCES, acquireLock, projectSource, releaseLock, type SourceReport } from '@/lib/crm/project'
import { missedCallTasksRun } from '@/lib/crm/missedCallTasks'
import { syncNextContact } from '@/lib/crm/dealTasksSync'

// Э1 розничной CRM: каждую минуту раскладывает новые сообщения, звонки и заявки
// по клиентам и в их ленту (contacts / contact_channels / activities). Сами вебхуки
// не трогаем: приём остаётся как был, разбор идёт следом и его можно повторить.
// ?limit=N — размер пачки на источник (по умолчанию 500, первый проход догоняет историю).
export const runtime = 'nodejs'
export const maxDuration = 60

async function run(req: Request) {
  if (req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }
  const limit = Math.min(Math.max(Number(new URL(req.url).searchParams.get('limit')) || 500, 1), 2000)
  const sb = createServiceClient()
  if (!(await acquireLock(sb))) return NextResponse.json({ ok: true, skipped: 'locked' })

  const reports: SourceReport[] = []
  const errors: string[] = []
  let callbacks = 0
  try {
    for (const src of SOURCES) {
      try {
        reports.push(await projectSource(sb, src, limit))
      } catch (e) {
        // Один сломанный источник не останавливает остальные; курсор его не сдвинулся.
        errors.push(`${src.name}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    // 20.4: пропущенный → «Перезвонить» в сделке приложения. Сразу после разбора звонков,
    // под тем же замком: два прохода иначе поставили бы задачу дважды.
    try {
      const cb = await missedCallTasksRun(sb)
      for (const id of cb.dealIds) await syncNextContact(sb, id)
      callbacks = cb.created
    } catch (e) {
      errors.push(`callbacks: ${e instanceof Error ? e.message : String(e)}`)
    }
  } finally {
    await releaseLock(sb)
  }
  if (errors.length) {
    console.error('[cron/crm-project]', errors.join('; '))
    return NextResponse.json({ ok: false, reports, callbacks, errors }, { status: 500 })
  }
  return NextResponse.json({ ok: true, reports, callbacks })
}

export const GET = (req: Request) => withCronRun('crm-project', req, () => run(req))
