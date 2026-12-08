// Статус исполнителя очереди задач владельца — одно правило для бота, дайджеста,
// экранов и коннектора. Воркер жив, пока не истёк срок, который он объявил при отметке
// (облачный исполнитель — до следующего часового запуска), а у старых отметок без срока —
// 5 минут после last_seen, как было.
import type { SupabaseClient } from '@supabase/supabase-js'

export const CLOUD_WORKER_ID = 'cloud'
/** Облачный исполнитель запускается раз в час с 8 до 22 МСК; запас на задержку запуска и долгую задачу. */
export const CLOUD_WORKER_TTL_MIN = 90
const LEGACY_TTL_MS = 5 * 60_000

export type WorkerRow = { worker_id: string; machine: string | null; last_seen: string; alive_until?: string | null }

export function workerAliveUntil(w: Pick<WorkerRow, 'last_seen' | 'alive_until'>): number {
  if (w.alive_until) return new Date(w.alive_until).getTime()
  return new Date(w.last_seen).getTime() + LEGACY_TTL_MS
}

export function isWorkerAlive(w: Pick<WorkerRow, 'last_seen' | 'alive_until'> | null | undefined, now = Date.now()): boolean {
  return !!w && workerAliveUntil(w) > now
}

export type WorkerStatus = { alive: boolean; cloud: boolean; latest: WorkerRow | null; live: WorkerRow[] }

export async function loadWorkerStatus(db: SupabaseClient, now = Date.now()): Promise<WorkerStatus> {
  const { data } = await db.from('owner_task_workers')
    .select('worker_id, machine, last_seen, alive_until').order('last_seen', { ascending: false }).limit(10)
  const rows = (data ?? []) as WorkerRow[]
  const live = rows.filter(w => isWorkerAlive(w, now))
  return { alive: live.length > 0, cloud: live.some(w => w.worker_id === CLOUD_WORKER_ID), latest: rows[0] ?? null, live }
}

export async function heartbeat(db: SupabaseClient, workerId: string, ttlMin: number, machine = workerId) {
  const now = Date.now()
  const { error } = await db.from('owner_task_workers').upsert({
    worker_id: workerId, machine,
    last_seen: new Date(now).toISOString(),
    alive_until: new Date(now + ttlMin * 60_000).toISOString(),
  })
  if (error) throw new Error(error.message)
}
