import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { withCronRun } from '@/lib/cronRuns'
import { runAutoAssign } from '@/lib/crm/autoAssign'

// Раз в 5 минут: новые клиенты «Входящих» без ответственного → продавец на смене (lib/crm/autoAssign.ts).
// ?dry=1 — посчитать и ничего не записать. В amoCRM ничего не пишется.
export const runtime = 'nodejs'
export const maxDuration = 60

async function run(req: Request) {
  if (req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }
  const dry = new URL(req.url).searchParams.get('dry') === '1'
  try {
    return NextResponse.json({ ok: true, dry, ...(await runAutoAssign(createServiceClient(), Date.now(), !dry)) })
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}

export const GET = (req: Request) => withCronRun('crm-assign', req, () => run(req))
