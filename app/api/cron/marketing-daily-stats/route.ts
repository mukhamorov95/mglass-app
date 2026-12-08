import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { withCronRun } from '@/lib/cronRuns'
import { amoGetAll } from '@/lib/amocrm'
import type { AmoLeadLite } from '@/lib/marketing/channels'
import { getMetrikaToken } from '@/lib/marketing/metrikaToken'
import { SITES } from '@/lib/marketing/sites'
import { addDays, fetchMetrika, todayMoscow } from '@/lib/marketing/traffic'
import { channelRows, pageRows, siteRows, type PageRow, type StatRow } from '@/lib/marketing/dailyStats'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// Цифры дня для утреннего маркетинг-разбора: визиты сайтов (Метрика), входы с поиска
// по страницам и заявки amo по каналам → marketing_daily_stats. amo — только чтение.
// Окно 35 дней (5 недель — хватает на «Счёт недели» за 4 недели) перезаписывается:
// Метрика доуточняет визиты, у заявок меняется статус.
// ?days=90 — разовая подгрузка истории.
const WINDOW_DAYS = 35

async function searchPages(counterId: number, date1: string, date2: string, token: string): Promise<PageRow[]> {
  const q = new URLSearchParams({
    ids: String(counterId),
    metrics: 'ym:s:visits',
    dimensions: 'ym:s:date,ym:s:startURLPath',
    date1,
    date2,
    filters: "ym:s:isRobot=='No' AND ym:s:lastsignTrafficSource=='organic'",
    limit: '10000',
  })
  const res = await fetch(`https://api-metrika.yandex.net/stat/v1/data?${q}`, { headers: { Authorization: `OAuth ${token}` }, cache: 'no-store' })
  const body = (await res.json().catch(() => ({}))) as { data?: { dimensions: { name?: string | null }[]; metrics: number[] }[]; message?: string }
  if (!res.ok) throw new Error(`Метрика (страницы) ${res.status}: ${body.message ?? 'без пояснения'}`)
  return (body.data ?? []).map((r) => ({ date: String(r.dimensions[0]?.name ?? ''), path: String(r.dimensions[1]?.name ?? ''), visits: r.metrics[0] ?? 0 }))
}

export async function GET(req: NextRequest) {
  return withCronRun('marketing-daily-stats', req, async () => {
    const secret = process.env.CRON_SECRET
    if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 })
    }
    const days = Math.min(Math.max(Number(req.nextUrl.searchParams.get('days')) || WINDOW_DAYS, 1), 180)
    const to = todayMoscow()
    const from = addDays(to, -days)
    const rows: StatRow[] = []
    const errors: string[] = []

    const { token, error: tokenError } = await getMetrikaToken()
    if (!token) errors.push(`Метрика: нет токена${tokenError ? ` (${tokenError})` : ''}`)
    else {
      for (const s of SITES) {
        try {
          const m = await fetchMetrika(s.metrikaId, [{ from, to, partial: false }], token)
          rows.push(...siteRows(s.slug, m.rows))
          rows.push(...pageRows(s.slug, await searchPages(s.metrikaId, from, to, token)))
        } catch (e) {
          errors.push(`${s.domain}: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
    }

    try {
      const leads = await amoGetAll<AmoLeadLite>('/leads', { 'filter[created_at][from]': String(Date.parse(`${from}T00:00:00+03:00`) / 1000) }, 'leads')
      rows.push(...channelRows(leads))
    } catch (e) {
      errors.push(`amo: ${e instanceof Error ? e.message : String(e)}`)
    }

    const svc = createServiceClient()
    const now = new Date().toISOString()
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await svc.from('marketing_daily_stats').upsert(rows.slice(i, i + 500).map((r) => ({ ...r, updated_at: now })), { onConflict: 'date,kind,key' })
      if (error) return NextResponse.json({ ok: false, error: `запись: ${error.message}`, errors })
    }
    return NextResponse.json({ ok: errors.length === 0, error: errors.join('; ') || undefined, from, to, rows: rows.length })
  })
}
