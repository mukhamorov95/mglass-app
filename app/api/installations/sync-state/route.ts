import { NextResponse } from 'next/server'
import { requirePageAccess } from '@/lib/apiAuth'
import { createServiceClient } from '@/lib/supabase-service'

// По какую дату на экране «Монтажи» есть выезды из календаря офиса и жив ли перенос.
// Без этой строки пустой декабрь читался бы как «выездов не было»: с 15.10 по 30.11
// перенос был разовый, в календаре шли выезды каждый день, а в приложении их не было.

export async function GET() {
  const role = await requirePageAccess('/installations')
  if (role instanceof NextResponse) return role
  const svc = createServiceClient()

  const [{ data: last }, { data: run }] = await Promise.all([
    svc.from('installations').select('scheduled_date')
      .eq('source', 'gcal').order('scheduled_date', { ascending: false }).limit(1),
    svc.from('cron_runs').select('last_ok_at, last_error, last_error_at').eq('job', 'gcal-installations').limit(1),
  ])

  return NextResponse.json({
    lastCardDate: last?.[0]?.scheduled_date ?? null,
    lastOkAt: run?.[0]?.last_ok_at ?? null,
    lastError: run?.[0]?.last_error ?? null,
    lastErrorAt: run?.[0]?.last_error_at ?? null,
  })
}
