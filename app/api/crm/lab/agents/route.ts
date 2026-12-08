import { NextResponse } from 'next/server'
import { requireOwner } from '@/lib/apiAuth'
import { createServiceClient } from '@/lib/supabase-service'

// Лаборатория дизайна (08.12): данные для прототипа «Командный центр ИИ». Только чтение, только владелец.
// Агенты — agent_settings (без memory/config), журнал — agent_logs за 14 дней, автоматизации — cron_runs.

export async function GET() {
  const guard = await requireOwner()
  if (guard instanceof NextResponse) return guard
  const sb = createServiceClient()
  const since = new Date(Date.now() - 14 * 86_400_000).toISOString()
  const [agents, logs, crons] = await Promise.all([
    sb.from('agent_settings').select('agent_key, name, description, enabled, last_run_at, total_runs, is_running, last_action_text'),
    sb.from('agent_logs').select('id, agent_key, level, message, summary, error, ran_at').gte('ran_at', since).order('ran_at', { ascending: false }).limit(300),
    sb.from('cron_runs').select('job, last_started_at, last_ok_at, last_error, last_error_at, last_ms'),
  ])
  const err = agents.error ?? logs.error ?? crons.error
  if (err) return NextResponse.json({ error: err.message }, { status: 500 })
  return NextResponse.json({ agents: agents.data, logs: logs.data, crons: crons.data }, { headers: { 'Cache-Control': 'no-store' } })
}
