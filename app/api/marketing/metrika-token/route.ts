import { NextResponse } from 'next/server'
import { requireOwner } from '@/lib/apiAuth'
import { getSessionUser } from '@/lib/getRole'
import { SITES } from '@/lib/marketing/sites'
import { createServiceClient } from '@/lib/supabase-service'
import { DIRECT_TOKEN_KEY } from '@/lib/marketing/metrikaToken'

// Принимает токен, который Яндекс вернул на страницу подключения, проверяет его
// запросом к Метрике и сохраняет. Сам токен в ответ не возвращается никогда.
export async function POST(req: Request) {
  const guard = await requireOwner()
  if (guard instanceof NextResponse) return guard
  const body = (await req.json().catch(() => null)) as { token?: unknown; kind?: unknown } | null
  const token = typeof body?.token === 'string' ? body.token.trim() : ''
  if (!/^[A-Za-z0-9_\-.]{20,400}$/.test(token)) return NextResponse.json({ error: 'Яндекс не вернул токен — нажмите «Подключить» ещё раз' }, { status: 400 })
  if (body?.kind === 'direct') return saveDirectToken(token)

  const res = await fetch('https://api-metrika.yandex.net/management/v1/counters?per_page=1000', { headers: { Authorization: `OAuth ${token}` }, cache: 'no-store' })
  const data = (await res.json().catch(() => ({}))) as { counters?: { id: number }[]; message?: string }
  if (!res.ok) return NextResponse.json({ error: `Метрика не приняла токен (${res.status}): ${data.message ?? 'без пояснения'}` }, { status: 400 })
  const ids = new Set((data.counters ?? []).map((c) => c.id))
  const found = SITES.filter((s) => ids.has(s.metrikaId)).map((s) => s.domain)
  const missing = SITES.filter((s) => !ids.has(s.metrikaId)).map((s) => s.domain)
  if (!found.length) return NextResponse.json({ error: 'У этого аккаунта Яндекса нет доступа ни к одному нашему счётчику — войдите в Яндекс под аккаунтом, где лежат счётчики, и подключите снова' }, { status: 400 })

  const user = await getSessionUser()
  const { data: saved, error } = await createServiceClient()
    .from('integration_tokens')
    .upsert({ key: 'yandex_metrika', token, scope: 'metrika:read', updated_at: new Date().toISOString(), updated_by: user?.id ?? null })
    .select('key')
  if (error || !saved?.length) return NextResponse.json({ error: `Не сохранено: ${error?.message ?? 'база не вернула запись'}` }, { status: 500 })
  return NextResponse.json({ ok: true, found, missing })
}

// Токен логина Директа: проверяем, что он видит расход каждого сайта со своим логином Директа.
async function saveDirectToken(token: string) {
  const sites = SITES.filter((s) => s.directLogin)
  const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
  for (const s of sites) {
    const q = new URLSearchParams({ ids: String(s.metrikaId), metrics: 'ym:ad:RUBAdCost', dimensions: 'ym:ad:date', date1: day, date2: day, direct_client_logins: s.directLogin! })
    const res = await fetch(`https://api-metrika.yandex.net/stat/v1/data?${q}`, { headers: { Authorization: `OAuth ${token}` }, cache: 'no-store' })
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { message?: string }
      const hint = res.status === 403 ? ` — войдите в Яндекс под логином Директа «${s.directLogin}» и подключите снова` : ''
      return NextResponse.json({ error: `Расход Директа для ${s.domain} не читается (${res.status}: ${d.message ?? 'без пояснения'})${hint}` }, { status: 400 })
    }
  }
  const user = await getSessionUser()
  const logins = [...new Set(sites.map((s) => s.directLogin!))]
  const { data: saved, error } = await createServiceClient()
    .from('integration_tokens')
    .upsert({ key: DIRECT_TOKEN_KEY, token, scope: 'metrika:read (расход Директа)', account: logins.join(', '), updated_at: new Date().toISOString(), updated_by: user?.id ?? null })
    .select('key')
  if (error || !saved?.length) return NextResponse.json({ error: `Не сохранено: ${error?.message ?? 'база не вернула запись'}` }, { status: 500 })
  return NextResponse.json({ ok: true, logins })
}
