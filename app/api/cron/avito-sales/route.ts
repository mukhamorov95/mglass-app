import { delegatedReplies } from '@/lib/avito/delegatedReplies'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { runSales } from '@/lib/avito/sales'

export const maxDuration = 300
export async function GET(req: NextRequest) {
  if (!process.env.CRON_SECRET || req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }
  const db = createServiceClient()
  const failed = await delegatedReplies(db).catch(()=>1)
  const result = await runSales(db)
  if (failed) result.errors.push('delegated reply review')
  return NextResponse.json(result, { status: result.errors.length ? 500 : 200 })
}
