import { NextResponse } from 'next/server'
import { requireAnyPageAccess } from '@/lib/apiAuth'
import { createServiceClient } from '@/lib/supabase-service'

// Сколько розничной работы на самом деле идёт через приложение. Экраны «Сделки» и
// «Расчёты» построены и открыты, но просчёт розницы живёт в AmoCRM и в книге продаж,
// поэтому пустой список читается как «продаж не было». Знаменатель — книга продаж
// (crm_sales), она же источник /sales. Разбор 30.11: docs/MASTER_ROUTE.md, этап Д6.

export async function GET() {
  const role = await requireAnyPageAccess(['/deals', '/calculations'])
  if (role instanceof NextResponse) return role
  const svc = createServiceClient()

  // Месяц целиком: текущий, по московской дате
  const now = new Date(Date.now() + 3 * 3600_000)
  const from = `${now.toISOString().slice(0, 7)}-01`

  const [deals, calcs, sales] = await Promise.all([
    svc.from('deals').select('id', { count: 'exact', head: true }).gte('created_at', from).is('archived_at', null),
    svc.from('calculations').select('id', { count: 'exact', head: true }).gte('created_at', from).is('archived_at', null),
    svc.from('crm_sales').select('id', { count: 'exact', head: true }).gte('sale_date', from),
  ])

  return NextResponse.json({
    month: from.slice(0, 7),
    deals: deals.count ?? 0,
    calculations: calcs.count ?? 0,
    sales: sales.count ?? 0,
  })
}
