import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { toDigest } from '@/lib/ownerDigest'
import { writeMemory, writeLog, startRun, finishRun, failRun } from '@/lib/agentMemory'
import { launchedOrders } from '@/lib/liveOrders'
import { readPaged } from '@/lib/production/paged'
import { weekly, type Entry } from '@/lib/agents/weekly'

export const runtime = 'nodejs'
export const maxDuration = 60

export async function GET(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get('authorization') !== 'Bearer ' + process.env.CRON_SECRET) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  if (!await startRun('ceo')) return NextResponse.json({ ok: true, skipped: true })
  try {
    const db = createServiceClient()
    const rows = await readPaged<Entry>((from, to) => launchedOrders(db,
      'id,custom_number,client_name,launched_at,total_after_discount,total_sale_inc_vat,notes')
      .order('id').range(from, to) as unknown as PromiseLike<{ data: Entry[] | null; error: { message: string } | null }>)
    const result = weekly(rows, new Date())
    const body = result.summary + ' Только внешние заказы. Суммы по отметкам CRM, банковские поступления проверяются отдельно.'
      + (result.unreadable ? ' Не прочитано записей — ' + result.unreadable : '')
    await toDigest(db, { source: 'agent-ceo', block: 'sales', title: result.summary, body })
    await writeMemory('ceo', { last_report_at: new Date().toISOString(), last_focus: result.action, weekly_comparison: result })
    await writeLog('ceo', result.unreadable ? 'warn' : 'success', body, result)
    await finishRun('ceo', result.summary)
    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    await failRun('ceo', String(error))
    return NextResponse.json({ ok: false, error: 'Не удалось сверить B2B' }, { status: 500 })
  }
}

export const POST = GET
