import 'server-only'
import { createServiceClient } from '@/lib/supabase-service'

// Сохранённый снимок amo (таблица crm_amo_snapshots). CRM работает с ним как с точкой отсчёта:
// вход в воронку и задачи не ходит в amo. Новый снимок — только по кнопке владельца/РОП
// или один раз, если снимка ещё нет. Только сервер (service-role).

export type SnapshotKind = 'pipeline' | 'agenda'

export async function loadAmoSnapshot<T>(kind: SnapshotKind): Promise<{ data: T; takenAt: number } | null> {
  const { data, error } = await createServiceClient().from('crm_amo_snapshots')
    .select('data, taken_at').eq('kind', kind).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  const row = data as { data: T; taken_at: string }
  return { data: row.data, takenAt: Date.parse(row.taken_at) }
}

export async function saveAmoSnapshot(kind: SnapshotKind, data: unknown, takenAt: number, takenBy: string | null): Promise<void> {
  const { error } = await createServiceClient().from('crm_amo_snapshots')
    .upsert({ kind, data, taken_at: new Date(takenAt).toISOString(), taken_by: takenBy }, { onConflict: 'kind' })
  if (error) throw new Error(error.message)
}
