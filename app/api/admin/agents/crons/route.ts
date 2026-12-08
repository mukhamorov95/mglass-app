import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/apiAuth'
import { createServiceClient } from '@/lib/supabase-service'

// Автоматизации (cron_runs) для «Командного центра ИИ» в /admin/agents. Только чтение, только админ.
export async function GET() {
  const guard = await requireAdmin()
  if (guard instanceof NextResponse) return guard
  const { data, error } = await createServiceClient().from('cron_runs').select('job, last_started_at, last_ok_at, last_error, last_error_at, last_ms')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ crons: data }, { headers: { 'Cache-Control': 'no-store' } })
}
