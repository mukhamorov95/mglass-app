import { createServiceClient } from '@/lib/supabase-service'

// Снимки amo в базе (crm_snapshots): CRM читает их, а не amo на каждый вход. Только сервер.
export async function readSnapshot<T>(key: string): Promise<{ data: T; at: number } | null> {
  const { data, error } = await createServiceClient().from('crm_snapshots').select('data, taken_at').eq('key', key).maybeSingle()
  if (error) throw new Error(`снимок ${key}: ${error.message}`)
  const row = data as { data: T; taken_at: string } | null
  return row ? { data: row.data, at: Date.parse(row.taken_at) } : null
}

export async function writeSnapshot(key: string, payload: unknown, at = Date.now()): Promise<void> {
  const { error } = await createServiceClient().from('crm_snapshots')
    .upsert({ key, data: payload, taken_at: new Date(at).toISOString() }).select('key')
  if (error) throw new Error(`снимок ${key} не записан: ${error.message}`)
}

// Дешёвая сверка: у каждой копии сервера своя память, а снимок мог обновить владелец на другой.
export async function snapshotAt(key: string): Promise<number | null> {
  const { data, error } = await createServiceClient().from('crm_snapshots').select('taken_at').eq('key', key).maybeSingle()
  if (error) throw new Error(`снимок ${key}: ${error.message}`)
  const row = data as { taken_at: string } | null
  return row ? Date.parse(row.taken_at) : null
}
