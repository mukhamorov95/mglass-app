import 'server-only'
import type { DailyRow } from '@/lib/marketing/funnel'
import type { SiteEntry } from '@/lib/marketing/sites'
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
