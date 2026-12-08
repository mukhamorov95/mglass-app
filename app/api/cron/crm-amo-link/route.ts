import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { withCronRun } from '@/lib/cronRuns'
import { amoDealsByPhones } from '@/lib/crm/amoLinkFetch'

// Э1, шаг B: клиент «Входящих» ↔ контакт amoCRM. Раз в 5 минут берёт до 30 клиентов с
// телефоном, которых давно не сверяли, ищет номер в amo (только GET) и запоминает
// amo_contact_id. Ответственного берёт из amo, пока его не закрепили во «Входящих»
// вручную (owner_source = 'app'). В amoCRM ничего не пишется.
export const runtime = 'nodejs'
export const maxDuration = 60

const BATCH = 30
// Каждый клиент — несколько запросов в amo, а amo временами отвечает по 8 с: пачка из 30
// упиралась в лимит функции 60 с (Vercel убивал крон, журнал не записывался). Новых клиентов
// после 45 с не начинаем — остаток возьмёт следующий запуск через 5 минут.
const TIME_BUDGET_MS = 45_000
const RECHECK_HOURS = 24

async function run(req: Request) {
  if (req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }
  const sb = createServiceClient()
  const stale = new Date(Date.now() - RECHECK_HOURS * 3600_000).toISOString()

  // Сначала активные за 30 дней: им ответственный нужен во «Входящих» сейчас.
  const { data: list, error } = await sb.from('contacts')
    .select('id, owner_source, amo_contact_id, contact_channels!inner(kind, value)')
    .in('contact_channels.kind', ['phone'])
    .gte('last_activity_at', new Date(Date.now() - 30 * 86_400_000).toISOString())
    .or(`amo_checked_at.is.null,amo_checked_at.lt.${stale}`)
    .order('amo_checked_at', { ascending: true, nullsFirst: true })
    .order('last_activity_at', { ascending: false })
    .limit(BATCH)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const { data: staff } = await sb.from('users').select('id, amo_user_id').not('amo_user_id', 'is', null)
  const byAmo = new Map(((staff ?? []) as { id: string; amo_user_id: number }[]).map(u => [Number(u.amo_user_id), u.id]))

  let linked = 0, owners = 0, notFound = 0, deferred = 0
  const errors: string[] = []
  const t0 = Date.now()
  for (const c of (list ?? []) as { id: number; owner_source: string | null; amo_contact_id: number | null; contact_channels: { kind: string; value: string }[] }[]) {
    if (Date.now() - t0 > TIME_BUDGET_MS) { deferred++; continue }
    try {
      const found = await amoDealsByPhones(c.contact_channels.map(ch => ch.value))
      const patch: Record<string, unknown> = { amo_checked_at: new Date().toISOString() }
      if (!found.amoContactId) notFound++
      if (found.amoContactId && !c.amo_contact_id) patch.amo_contact_id = found.amoContactId
      const owner = found.responsibleAmoId != null ? byAmo.get(found.responsibleAmoId) : undefined
      if (owner && c.owner_source !== 'app') { patch.owner_user_id = owner; patch.owner_source = 'amo' }

      let { error: uErr } = await sb.from('contacts').update(patch).eq('id', c.id)
      // amo_contact_id уникален: тот же контакт amo уже у другого нашего клиента (Telegram без
      // телефона и звонок — два клиента у нас, один в amo). Склейку не делаем молча — пишем без связи.
      if (uErr?.code === '23505' && 'amo_contact_id' in patch) {
        delete patch.amo_contact_id
        ;({ error: uErr } = await sb.from('contacts').update(patch).eq('id', c.id))
      }
      if (uErr) throw new Error(uErr.message)
      if (patch.amo_contact_id) linked++
      if (patch.owner_user_id) owners++
    } catch (e) {
      errors.push(`${c.id}: ${e instanceof Error ? e.message : String(e)}`)
      if (errors.length >= 3) break   // amo недоступен — не жжём остаток пачки
    }
  }
  if (errors.length) console.error('[cron/crm-amo-link]', errors.join('; '))
  return NextResponse.json({ ok: errors.length === 0, checked: (list ?? []).length - deferred, deferred, linked, owners, notFound, errors }, { status: errors.length >= 3 ? 500 : 200 })
}

export const GET = (req: Request) => withCronRun('crm-amo-link', req, () => run(req))
