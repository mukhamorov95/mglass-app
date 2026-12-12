import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { withCronRun } from '@/lib/cronRuns'
import { amoGetAll, getPipelines } from '@/lib/amocrm'
import { findSalesPipeline, salesStageMap } from '@/lib/salesZones'
import type { AmoLeadLite } from '@/lib/marketing/channels'
import { getDirectSpendToken, getMetrikaToken } from '@/lib/marketing/metrikaToken'
import { SITES, type SiteEntry } from '@/lib/marketing/sites'
import { addDays, fetchMetrika, todayMoscow } from '@/lib/marketing/traffic'
import { channelRows, GOAL_KEYS, pageRows, siteRows, withGoals, withSpend, type GoalKey, type GoalRow, type PageRow, type SpendRow, type StatRow } from '@/lib/marketing/dailyStats'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// Цифры дня для утреннего маркетинг-разбора: визиты сайтов (Метрика), входы с поиска
// по страницам, обращения (цели), расход Директа и заявки amo по каналам → marketing_daily_stats. amo — только чтение.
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
  const body = (await res.json().catch(() => ({}))) as { data?: { dimensions: { id?: string | null; name?: string | null }[]; metrics: number[] }[]; total_rows?: number; message?: string }
  if (!res.ok) throw new Error(`Метрика (страницы) ${res.status}: ${body.message ?? 'без пояснения'}`)
  // Первый снимок 09.12 не записал ни одной страницы при 17 входах с поиска на сайт зеркал:
  // берём путь и из id, а пустой результат при непустом ответе — ошибка в журнал, а не тишина.
  const rows = (body.data ?? []).map((r) => ({
    date: String(r.dimensions[0]?.name ?? r.dimensions[0]?.id ?? ''),
    path: String(r.dimensions[1]?.name ?? r.dimensions[1]?.id ?? ''),
    visits: r.metrics[0] ?? 0,
  }))
  const usable = rows.filter((r) => r.path && r.visits > 0).length
  if ((body.data?.length ?? 0) > 0 && !usable) throw new Error(`Метрика (страницы): ${body.data!.length} строк без пути, пример ${JSON.stringify(body.data![0].dimensions).slice(0, 200)}`)
  return rows
}

type MetrikaData = { data?: { dimensions: { id?: string | null; name?: string | null }[]; metrics: number[] }[]; message?: string }

async function metrikaGet(params: Record<string, string>, token: string, what: string): Promise<MetrikaData> {
  const res = await fetch(`https://api-metrika.yandex.net/stat/v1/data?${new URLSearchParams({ limit: '10000', ...params })}`, { headers: { Authorization: `OAuth ${token}` }, cache: 'no-store' })
  const body = (await res.json().catch(() => ({}))) as MetrikaData
  if (!res.ok) throw new Error(`Метрика (${what}) ${res.status}: ${body.message ?? 'без пояснения'}`)
  return body
}

// Достижения целей сайта по дням и источнику последнего значимого перехода.
async function goalRows(site: SiteEntry, date1: string, date2: string, token: string): Promise<{ rows: GoalRow[]; collected: GoalKey[] }> {
  const collected = GOAL_KEYS.filter((g) => site.goalIds[g])
  if (!collected.length) return { rows: [], collected }
  const body = await metrikaGet({
    ids: String(site.metrikaId),
    metrics: collected.map((g) => `ym:s:goal${site.goalIds[g]}reaches`).join(','),
    dimensions: 'ym:s:date,ym:s:lastsignTrafficSource',
    date1,
    date2,
    filters: "ym:s:isRobot=='No'",
  }, token, 'цели')
  const rows: GoalRow[] = []
  for (const r of body.data ?? []) {
    const date = String(r.dimensions[0]?.name ?? '')
    const source = String(r.dimensions[1]?.id ?? '')
    collected.forEach((goal, i) => rows.push({ date, source, goal, reaches: r.metrics[i] ?? 0 }))
  }
  return { rows, collected }
}

// Расход Директа по дням — через Метрику, токеном логина Директа (у владельца счётчика доступа к Директу нет).
// Только RUBAdCost: ym:ad:clicks этому счётчику отвечает 400 «direct is not enabled» и ронял весь расход (08.12).
async function spendRows(site: SiteEntry, date1: string, date2: string, token: string): Promise<SpendRow[]> {
  const body = await metrikaGet({
    ids: String(site.metrikaId),
    metrics: 'ym:ad:RUBAdCost',
    dimensions: 'ym:ad:date',
    date1,
    date2,
    direct_client_logins: site.directLogin!,
  }, token, 'расход Директа')
  return (body.data ?? []).map((r) => ({ date: String(r.dimensions[0]?.name ?? ''), spend: r.metrics[0] ?? 0 }))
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
    const direct = await getDirectSpendToken()
    if (!token) errors.push(`Метрика: нет токена${tokenError ? ` (${tokenError})` : ''}`)
    else {
      for (const s of SITES) {
        try {
          const m = await fetchMetrika(s.metrikaId, [{ from, to, partial: false }], token)
          let site = siteRows(s.slug, m.rows)
          try {
            const g = await goalRows(s, from, to, token)
            site = withGoals(site, s.slug, g.rows, g.collected)
          } catch (e) {
            errors.push(`${s.domain}: ${e instanceof Error ? e.message : String(e)}`)
          }
          if (s.directLogin && direct.token) {
            try {
              site = withSpend(site, s.slug, await spendRows(s, from, to, direct.token))
            } catch (e) {
              errors.push(`${s.domain}: ${e instanceof Error ? e.message : String(e)}`)
            }
          }
          rows.push(...site)
          try {
            const pages = pageRows(s.slug, await searchPages(s.metrikaId, from, to, token))
            const searchVisits = site.reduce((n, r) => n + (r.metrics.yandex ?? 0) + (r.metrics.google ?? 0) + (r.metrics.otherSearch ?? 0), 0)
            if (!pages.length && searchVisits > 0) errors.push(`${s.domain}: Метрика (страницы) — пусто при ${searchVisits} входах с поиска`)
            rows.push(...pages)
          } catch (e) {
            errors.push(`${s.domain}: ${e instanceof Error ? e.message : String(e)}`)
          }
        } catch (e) {
          errors.push(`${s.domain}: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
    }

    try {
      const leads = await amoGetAll<AmoLeadLite>('/leads', { 'filter[created_at][from]': String(Date.parse(`${from}T00:00:00+03:00`) / 1000) }, 'leads')
      // Зона этапа — для «заявка с рекламы дошла до замера / до оплаты». Без воронки зоны не считаются, заявки — считаются.
      let zones: ReturnType<typeof salesStageMap> = new Map()
      try {
        zones = salesStageMap(findSalesPipeline(await getPipelines()))
      } catch (e) {
        errors.push(`amo (воронки): ${e instanceof Error ? e.message : String(e)}`)
      }
      rows.push(...channelRows(leads, (id) => zones.get(id)?.zone ?? null))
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
