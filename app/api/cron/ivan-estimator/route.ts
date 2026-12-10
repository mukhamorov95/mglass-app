import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { runIvanEstimator } from '@/lib/crm/ivanEstimator'

export const maxDuration = 300
export async function GET(req: NextRequest) {
  if (!process.env.CRON_SECRET || req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }
  const result = await runIvanEstimator(createServiceClient())
  return NextResponse.json(result, { status: result.errors.length ? 500 : 200 })
}
