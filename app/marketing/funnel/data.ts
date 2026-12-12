import 'server-only'
import type { DailyRow } from '@/lib/marketing/funnel'
import type { SiteEntry } from '@/lib/marketing/sites'
import { MAX_NATIVE_INTAKE_ROWS, nativeIntakeBounds, nativeIntakeRoutes, summarizeNativeIntake, type NativeIntakeResult, type NativeIntakeRow } from '@/lib/marketing/nativeIntake'
import { createServiceClient } from '@/lib/supabase-service'

// Строки ежедневного сбора одного сайта: его визиты/обращения/расход и заявки его каналов.
// Service-role: таблица без политик; роль проверяют вызывающие — страница и действие (requireMarketing).
export async function loadDailyRows(site: SiteEntry, from: string): Promise<{ rows: DailyRow[]; error: string | null }> {
  const svc = createServiceClient()
  const rows: DailyRow[] = []
  const parts: [string, string[]][] = [['site', [site.slug]], ['channel', site.channels]]
  for (const [kind, keys] of parts) {
    for (let page = 0; ; page++) {
      const { data, error } = await svc
        .from('marketing_daily_stats')
        .select('date,kind,key,metrics')
        .eq('kind', kind)
        .in('key', keys)
        .gte('date', from)
        .order('date')
        .order('key')
        .range(page * 1000, page * 1000 + 999)
      if (error) return { rows: [], error: error.message }
      rows.push(...((data ?? []) as DailyRow[]))
      if (!data || data.length < 1000) break
    }
  }
  return { rows, error: null }
}

// Вызывается после requireMarketing. Читаем только код, ссылку и тип сделки,
// на страницу передаём уже агрегаты. Один ограниченный запрос, без догрузки списка клиентов.
export async function loadNativeIntake(slug: string, from: string, to: string): Promise<NativeIntakeResult> {
  const routes = nativeIntakeRoutes(slug)
  if (!routes.length) return { kind: 'not-mapped' }
  const { start, end } = nativeIntakeBounds(from, to)
  try {
    const { data, error } = await createServiceClient()
      .from('site_leads')
      .select('source,deal_id,deal:deals!site_leads_deal_id_fkey(system_of_record)')
      .in('source', routes.map(r => r.code))
      .gte('created_at', start)
      .lt('created_at', end)
      .order('id')
      .limit(MAX_NATIVE_INTAKE_ROWS + 1)
      .returns<NativeIntakeRow[]>()
    if (error || !data) return { kind: 'unavailable' }
    return summarizeNativeIntake(slug, data)
  } catch {
    return { kind: 'unavailable' }
  }
}
