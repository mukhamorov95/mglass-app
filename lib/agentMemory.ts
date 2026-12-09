import { createClient } from '@supabase/supabase-js'

function db() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  )
}

export type LogLevel = 'info' | 'success' | 'warn' | 'error' | 'skip' | 'idle'

const LEVEL_ICONS: Record<LogLevel, string> = {
  success: '✅',
  info:    'ℹ️',
  warn:    '⚠️',
  error:   '❌',
  skip:    '⏭',
  idle:    '😴',
}

/** Читает память агента из БД */
export async function readMemory<T extends Record<string, unknown>>(agentKey: string): Promise<T> {
  const supabase = db()
  const { data } = await supabase
    .from('agent_settings')
    .select('memory')
    .eq('agent_key', agentKey)
    .single()
  return ((data?.memory ?? {}) as T)
}

/** Записывает память агента (merge с существующей) */
export async function writeMemory(agentKey: string, patch: Record<string, unknown>): Promise<void> {
  const supabase = db()
  const current = await readMemory(agentKey)
  await supabase
    .from('agent_settings')
    .update({ memory: { ...current, ...patch }, updated_at: new Date().toISOString() })
    .eq('agent_key', agentKey)
}

/** Пишет строку в лог агента */
export async function writeLog(
  agentKey: string,
  level: LogLevel,
  message: string,
  meta?: Record<string, unknown>,
): Promise<void> {
  const supabase = db()
  await supabase.from('agent_logs').insert({
    agent_key: agentKey,
    level,
    icon:      LEVEL_ICONS[level],
    message,
    meta:      meta ?? null,
    ran_at:    new Date().toISOString(),
  })
}

/** Обновляет статистику запуска (last_action_text, total_runs, last_run_at, is_running) */
// Включён ли агент рубильником на /admin/agents — для агентов, которые не идут через
// startRun (у них свой учёт запуска, например markAgentRun).
export async function isAgentEnabled(agentKey: string): Promise<boolean> {
  const { data } = await db().from('agent_settings').select('enabled').eq('agent_key', agentKey).maybeSingle()
  return data?.enabled === true
}

export async function startRun(agentKey: string): Promise<boolean> {
  const supabase = db()
  // Проверяем что агент включён
  const { data } = await supabase
    .from('agent_settings')
    .select('enabled, is_running')
    .eq('agent_key', agentKey)
    .single()
  if (!data?.enabled) return false
  await supabase
    .from('agent_settings')
    .update({ is_running: true, updated_at: new Date().toISOString() })
    .eq('agent_key', agentKey)
  return true
}

export async function finishRun(agentKey: string, lastActionText: string): Promise<void> {
  const supabase = db()
  await supabase
    .from('agent_settings')
    .update({
      is_running:       false,
      last_run_at:      new Date().toISOString(),
      last_action_text: lastActionText,
      updated_at:       new Date().toISOString(),
    })
    .eq('agent_key', agentKey)
  // Инкремент total_runs через rpc или read+write
  const { data } = await supabase
    .from('agent_settings')
    .select('total_runs')
    .eq('agent_key', agentKey)
    .single()
  await supabase
    .from('agent_settings')
    .update({ total_runs: ((data?.total_runs ?? 0) as number) + 1 })
    .eq('agent_key', agentKey)
}

export async function failRun(agentKey: string, error: string): Promise<void> {
  const supabase = db()
  await supabase
    .from('agent_settings')
    .update({ is_running: false, last_action_text: `❌ Ошибка: ${error}`, updated_at: new Date().toISOString() })
    .eq('agent_key', agentKey)
  await writeLog(agentKey, 'error', error)
}

/**
 * Отчёт агента о работе для экрана /admin/agents — одной строкой, для агентов без
 * startRun/finishRun (по вызову, кроны без модели). Строку agent_settings создаёт сам,
 * если её нет. Никогда не роняет вызывающий код: отчёт вторичен к работе.
 * В message — без имён, телефонов и сумм клиентов: экран видят не только владелец.
 */
export async function markAgentRun(
  agentKey: string,
  level: LogLevel,
  message: string,
  opts?: { name?: string; meta?: Record<string, unknown> },
): Promise<void> {
  try {
    const supabase = db()
    const now = new Date().toISOString()
    const { data } = await supabase.from('agent_settings').select('total_runs').eq('agent_key', agentKey).maybeSingle()
    if (data) {
      await supabase.from('agent_settings').update({
        last_run_at: now, last_action_text: message.slice(0, 300),
        total_runs: ((data.total_runs ?? 0) as number) + 1, updated_at: now,
      }).eq('agent_key', agentKey)
    } else {
      await supabase.from('agent_settings').insert({
        agent_key: agentKey, name: opts?.name ?? agentKey, enabled: true,
        last_run_at: now, last_action_text: message.slice(0, 300), total_runs: 1, updated_at: now,
      })
    }
    await writeLog(agentKey, level, message.slice(0, 500), opts?.meta)
  } catch { /* отчёт не должен ломать работу агента */ }
}
