import type { createServiceClient } from '@/lib/supabase-service'

type Task = { assignee: string | null; assignee_name: string | null }

// В ранних заявках сохранялся только UUID. Не меняем исторические подписи.
export async function fillTaskNames<T extends Task>(db: ReturnType<typeof createServiceClient>, tasks: T[]) {
  const ids = [...new Set(tasks.flatMap(t => t.assignee && !t.assignee_name ? [t.assignee] : []))]
  if (!ids.length) return tasks
  const { data } = await db.from('users').select('id, name').in('id', ids)
  const names = new Map((data ?? []).map(u => [u.id, u.name]))
  return tasks.map(t => t.assignee && !t.assignee_name
    ? { ...t, assignee_name: names.get(t.assignee) ?? null }
    : t)
}
