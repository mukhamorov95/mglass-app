'use server'

import { revalidatePath } from 'next/cache'
import { getSessionUser } from '@/lib/getRole'
import { buildFunnel, lastDays } from '@/lib/marketing/funnel'
import { SITES } from '@/lib/marketing/sites'
import { todayMoscow } from '@/lib/marketing/traffic'
import { createServiceClient } from '@/lib/supabase-service'
import { requireMarketing } from '../MarketingTabs'
import { loadDailyRows } from './data'

export type SnapshotState = { ok: boolean; message: string } | null

// «Зафиксировать точку»: цепочка сайта за последние N полных дней замораживается в marketing_snapshots.
export async function takeSnapshot(_prev: SnapshotState, form: FormData): Promise<SnapshotState> {
  await requireMarketing()
  const site = SITES.find((s) => s.slug === String(form.get('site')))
  if (!site) return { ok: false, message: 'Неизвестный сайт' }
  const days = Math.min(Math.max(Number(form.get('days')) || 30, 7), 90)
  const label = String(form.get('label') ?? '').trim().slice(0, 120)
  if (!label) return { ok: false, message: 'Назовите точку — например, «Точка 1 — 4 недели Директа»' }

  const { from, to } = lastDays(todayMoscow(), days)
  const { rows, error } = await loadDailyRows(site, from)
  if (error) return { ok: false, message: `Не прочитались цифры: ${error}` }
  if (!rows.some((r) => r.kind === 'site')) return { ok: false, message: 'За это окно нет данных сбора — точку не сохраняю' }

  const user = await getSessionUser()
  const { data, error: insertError } = await createServiceClient()
    .from('marketing_snapshots')
    .insert({ site: site.slug, label, window_from: from, window_to: to, metrics: buildFunnel(rows, site, from, to), created_by: user?.id ?? null })
    .select('id')
  if (insertError || !data?.length) return { ok: false, message: `Не сохранено: ${insertError?.message ?? 'база не вернула запись'}` }
  revalidatePath('/marketing/funnel')
  return { ok: true, message: `Сохранено: «${label}», ${from} — ${to}` }
}
