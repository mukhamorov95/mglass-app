import { NextRequest, NextResponse } from 'next/server'
import { requirePageAccess } from '@/lib/apiAuth'
import { getSessionUser } from '@/lib/getRole'
import { createServiceClient } from '@/lib/supabase-service'
import { validateSmetaRate, smetaRatesFromRows, type SmetaRateRow } from '@/lib/smeta/ratesStore'
import { checkTaxPct } from '@/lib/smeta/rates'
import type { Entity } from '@/lib/smeta/estimate'

export const dynamic = 'force-dynamic'

// Справочник сметчика (docs/smetchik/PLAN.md, этап 2). Финдеталь — только CFO: у таблицы нет
// клиентских политик, читает и пишет этот маршрут service-ключом после проверки доступа к /cfo.
const PAGE = '/cfo/smeta-rates'
const COLS = 'entity, key, label, unit, base, value, sort, source, review, updated_at, updated_by'
const ENTITIES: Entity[] = ['ip', 'ooo']

export async function GET() {
  const guard = await requirePageAccess(PAGE)
  if (guard instanceof NextResponse) return guard
  const { data, error } = await createServiceClient().from('smeta_rates').select(COLS).order('entity').order('sort')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const rows = (data ?? []) as SmetaRateRow[]
  // Рядом со строками — что из них получает ядро: налог с чека и чего не хватает.
  const summary = Object.fromEntries(ENTITIES.map(e => {
    const { rates, missing } = smetaRatesFromRows(e, rows)
    return [e, { checkTaxPct: checkTaxPct(rates.tax), percentsPct: Object.values(rates.percents).reduce((s, v) => s + (v ?? 0), 0), missing }]
  }))
  return NextResponse.json({ rows, summary }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function PUT(req: NextRequest) {
  const guard = await requirePageAccess(PAGE)
  if (guard instanceof NextResponse) return guard
  if (!['admin', 'ceo', 'cfo'].includes(guard)) return NextResponse.json({ error: 'Править ставки может владелец или финансовый директор' }, { status: 403 })

  const body = await req.json().catch(() => null) as { entity?: unknown; key?: unknown; value?: unknown } | null
  const entity = body?.entity === 'ip' || body?.entity === 'ooo' ? body.entity : null
  const key = typeof body?.key === 'string' ? body.key : ''
  const value = Number(typeof body?.value === 'string' ? body.value.replace(',', '.') : body?.value)
  if (!entity || !key) return NextResponse.json({ error: 'Нужны entity и key' }, { status: 400 })

  const user = await getSessionUser()
  const sb = createServiceClient({ actor: user?.id ?? null })
  const { data: cur, error: curErr } = await sb.from('smeta_rates').select('key, value').eq('entity', entity)
  if (curErr) return NextResponse.json({ error: curErr.message }, { status: 500 })
  const current = new Map((cur ?? []).map(r => [r.key as string, Number(r.value)]))
  if (!current.has(key)) return NextResponse.json({ error: `Ставки ${key} нет в справочнике` }, { status: 404 })
  const invalid = validateSmetaRate(entity, key, value, current)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })

  const by = user?.email ?? null
  const { data, error } = await sb.from('smeta_rates').update({ value, updated_by: by })
    .eq('entity', entity).eq('key', key).select(COLS)
  if (error || !data?.length) return NextResponse.json({ error: error?.message ?? 'Не сохранено' }, { status: 500 })
  await sb.from('smeta_rates_log').insert({ entity, key, old_value: current.get(key), new_value: value, changed_by: by })
  return NextResponse.json({ row: data[0] })
}
