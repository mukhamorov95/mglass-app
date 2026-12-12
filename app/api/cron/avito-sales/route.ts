import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { runSales } from '@/lib/avito/sales'

export const maxDuration = 300
export async function GET(req: NextRequest) {
  if (!process.env.CRON_SECRET || req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }
  const result = await runSales(createServiceClient())
  return NextResponse.json(result, { status: result.errors.length ? 500 : 200 })
}
