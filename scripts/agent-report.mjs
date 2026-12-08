// Отчёт агента Claude Code в приложение — экран /admin/agents.
// Агенты из .claude/agents вызывают его сами в начале и в конце работы:
//   node scripts/agent-report.mjs crm start "Утренний обход"
//   node scripts/agent-report.mjs crm done  "Обход: всё работает, PR #1320 — починил крон"
//   node scripts/agent-report.mjs crm plan  "Завтра: уровень 12 — быстрые ответы"
//   node scripts/agent-report.mjs crm error "Vercel-логи недоступны"
// В текст — без имён и телефонов клиентов и без сумм сделок.
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { loadEnvLocal } from './lib/envLocal.mjs'

const [key, kind, ...rest] = process.argv.slice(2)
const text = rest.join(' ').trim()
const KINDS = { start: 'info', done: 'success', plan: 'info', warn: 'warn', error: 'error' }
const ICONS = { info: 'ℹ️', success: '✅', warn: '⚠️', error: '❌' }

const registry = readFileSync(new URL('../lib/agents/registry.ts', import.meta.url), 'utf8')
const m = registry.match(new RegExp(`key: '${key}', name: '([^']+)'`))
if (!key || !m || !KINDS[kind] || !text) {
  console.error('Использование: node scripts/agent-report.mjs <агент из lib/agents/registry.ts> start|done|plan|warn|error "текст"')
  process.exit(1)
}

const env = { ...loadEnvLocal(), ...process.env }
if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Нет NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY — отчёт не записан')
  process.exit(0) // отчёт не должен ронять работу агента
}
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)
const now = new Date().toISOString()
const level = KINDS[kind]

const { data: row } = await sb.from('agent_settings').select('total_runs, memory').eq('agent_key', key).maybeSingle()
const patch = kind === 'plan'
  ? { memory: { ...(row?.memory ?? {}), plan: text.slice(0, 500), plan_at: now }, updated_at: now }
  : {
      last_run_at: now, last_action_text: text.slice(0, 300), updated_at: now,
      is_running: kind === 'start',
      ...(kind === 'done' ? { total_runs: (row?.total_runs ?? 0) + 1 } : {}),
    }
if (row) await sb.from('agent_settings').update(patch).eq('agent_key', key)
else await sb.from('agent_settings').insert({ agent_key: key, name: m[1], enabled: true, total_runs: 0, ...patch })

const prefix = { start: 'Начал: ', done: '', plan: 'План: ', warn: '', error: '' }[kind]
await sb.from('agent_logs').insert({ agent_key: key, level, icon: ICONS[level], message: (prefix + text).slice(0, 500), ran_at: now })
console.log(`✓ ${m[1]}: ${kind} — записано на экран агентов`)
