import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { withCronRun } from '@/lib/cronRuns'
import { retrySiteLeads } from '@/lib/configurator/leadDeal'
import { retrySiteOwners } from '@/lib/crm/siteDealOwner'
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
    const svc = createServiceClient()
    const now = Date.now()
    // Keep sticky contact assignment first, but a broken inbox query must not
    // stall the independent site-lead queue. Mark failures for the cron monitor.
    let autoAssignError = false
    const result = await runAutoAssign(svc, now, !dry).catch(() => { autoAssignError = true; return null })
    let recoveryError = false
    const siteRecovery = dry ? null : await retrySiteLeads(svc, now).catch(() => { recoveryError = true; return null })
    let legacyError = false
    if (!dry) await retrySiteOwners(svc).catch(() => { legacyError = true })
    const errors = [autoAssignError && 'inbox_assignment_failed', recoveryError && 'site_lead_recovery_failed',
      legacyError && 'legacy_site_assignment_failed'].filter(Boolean)
    return NextResponse.json({ ok: !errors.length, dry, ...result, siteRecovery, ...(errors.length ? { error: errors.join(', ') } : {}) },
      { status: errors.length ? 500 : 200 })
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}

export const GET = (req: Request) => withCronRun('crm-assign', req, () => run(req))
