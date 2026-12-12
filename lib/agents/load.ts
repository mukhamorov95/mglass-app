// Данные экрана /admin/agents: статус, сделанное сегодня и план по каждому агенту.
// Только сервер (service role) и только за requireOwner в маршруте.

import { isBotEnabled } from '@/lib/aiKillSwitch'
import { createServiceClient } from '@/lib/supabase-service'
import { OWNER_AGENTS, AGENT_BY_KEY, type AgentDef } from './registry'
import { computeStatus, mskDayStart, mskLabel, nextRuns, type AgentStatus } from './status'

type SettingsRow = {
  agent_key: string; enabled: boolean; is_running: boolean; last_run_at: string | null
  last_action_text: string | null; total_runs: number; memory: Record<string, unknown> | null
}
type LogRow = { id: number; agent_key: string; level: string; icon: string; message: string; ran_at: string }
type CronRow = { job: string; last_ok_at: string | null; last_error_at: string | null; last_error: string | null }

export type AgentCard = {
  key: string
  status: AgentStatus
  todayCount: number
  drafts?: number | null
  pending?: number | null
  ranToday?: boolean
  lastAction: string | null
  nextRun: string | null
  plan: string | null
}

export type AgentDetail = AgentCard & {
  def: AgentDef
  enabled: boolean | null
  isRunning: boolean
  totalRuns: number
  today: { time: string; icon: string; level: string; message: string }[]
  /** Прошлые запуски (до сегодняшнего дня, 14 дней): что агент нашёл и чем закончил. */
  history: { day: string; time: string; icon: string; level: string; message: string }[]
  planned: string[]
  memory: Record<string, unknown>
  ivanToday?: { replies: number; handovers: number; errors: number }
  pendingApprovals?: Record<string, unknown>[]
}

const LEVEL_ICON: Record<string, string> = { success: '✅', info: 'ℹ️', warn: '⚠️', error: '❌', skip: '⏭', idle: '😴' }

function planOf(memory: Record<string, unknown> | null | undefined): string | null {
  const p = memory?.plan
  return typeof p === 'string' && p.trim() ? p.trim() : null
}

async function ivanStats(since: string) {
  const sb = createServiceClient()
  const base = () => sb.from('crm_lead_events').select('id', { count: 'exact', head: true }).eq('author', 'AI').gte('created_at', since)
  const [replies, handovers, errors, lastReply, lastErr, enabled, controls, sent, review] = await Promise.all([
    base().eq('kind', 'message'),
    base().eq('kind', 'system').like('text', '🤝 Передано менеджеру%'),
    base().eq('kind', 'system').or('text.like.Ошибка AI%,text.like.⚠️ AI недоступен%'),
    sb.from('crm_lead_events').select('created_at').eq('author', 'AI').eq('kind', 'message')
      .order('created_at', { ascending: false }).limit(1).maybeSingle(),
    sb.from('crm_lead_events').select('created_at, text').eq('author', 'AI').eq('kind', 'system')
      .or('text.like.Ошибка AI%,text.like.⚠️ AI недоступен%')
      .order('created_at', { ascending: false }).limit(1).maybeSingle(),
    isBotEnabled(sb),
    sb.from('avito_sales_control').select('segment').not('enabled_since', 'is', null),
    sb.from('avito_sales_dispatch').select('created_at', {count:'exact'}).eq('state','sent')
      .gte('created_at',since).order('created_at',{ascending:false}).limit(1),
    sb.from('avito_sales_dispatch').select('state',{count:'exact',head:true}).eq('state','review'),
  ])
  if ([replies, handovers, errors, lastReply, lastErr].some(r => r.error)) throw Error('Недоступна история Ивана')
  return {
    enabled,
    sales: controls.error || sent.error || review.error ? null : {
      channels: (controls.data ?? []).map(row => row.segment as string),
      sent: sent.count ?? 0, review: review.count ?? 0, last: sent.data?.[0]?.created_at as string | undefined,
    },
    replies: replies.count ?? 0, handovers: handovers.count ?? 0, errors: errors.count ?? 0,
    lastReplyAt: (lastReply.data?.created_at as string | undefined) ?? null,
    lastErrorAt: (lastErr.data?.created_at as string | undefined) ?? null,
    lastError: (lastErr.data?.text as string | undefined) ?? null,
  }
}

async function loadRaw(keys: string[], now: Date) {
  const sb = createServiceClient()
  const since = mskDayStart(now).toISOString()
  const jobs = keys.map(k => AGENT_BY_KEY[k]?.cronJob).filter((j): j is string => !!j)
  const [settings, logs, crons, lastLogs] = await Promise.all([
    sb.from('agent_settings').select('agent_key, enabled, is_running, last_run_at, last_action_text, total_runs, memory').in('agent_key', keys),
    sb.from('agent_logs').select('id, agent_key, level, icon, message, ran_at').in('agent_key', keys)
      .gte('ran_at', since).order('ran_at', { ascending: false }).limit(500),
    jobs.length ? sb.from('cron_runs').select('job, last_ok_at, last_error_at, last_error').in('job', jobs) : Promise.resolve({ data: [] as CronRow[], error: null }),
    // последняя запись каждого агента — даже если не сегодня (для статуса «молчит»)
    Promise.all(keys.map(k => sb.from('agent_logs').select('agent_key, level, message, ran_at')
      .eq('agent_key', k).order('ran_at', { ascending: false }).limit(1).maybeSingle())),
  ])
  if ([settings, logs, crons, ...lastLogs].some(r => r.error)) throw Error('Не удалось прочитать журнал агентов')
  const needIvan = keys.includes('ivan')
  const ivan = needIvan ? await ivanStats(since) : null
  return {
    settings: new Map(((settings.data ?? []) as SettingsRow[]).map(r => [r.agent_key, r])),
    logs: (logs.data ?? []) as LogRow[],
    crons: new Map(((crons.data ?? []) as CronRow[]).map(r => [r.job, r])),
    lastLog: new Map(lastLogs.map(r => r.data).filter(Boolean).map(r => [(r as LogRow).agent_key, r as LogRow])),
    ivan,
  }
}

function card(def: AgentDef, raw: Awaited<ReturnType<typeof loadRaw>>, now: Date): AgentCard {
  const s = raw.settings.get(def.key)
  const cronRun = def.cronJob ? raw.crons.get(def.cronJob) ?? null : null
  const ivan = def.status === 'ivan' ? raw.ivan : null
  const status = computeStatus(def, { settings: s ?? null, lastLog: raw.lastLog.get(def.key) ?? null, cronRun, ivan }, now)
  const todayLogs = raw.logs.filter(l => l.agent_key === def.key).length
  const next = def.crons ? nextRuns(def.crons, now, 1)[0] : undefined
  return {
    key: def.key,
    status,
    todayCount: def.status === 'ivan' ? (ivan?.replies ?? 0) : todayLogs,
    lastAction: s?.last_action_text ?? null,
    nextRun: next ? mskLabel(next, now) : null,
    plan: planOf(s?.memory),
  }
}

export async function loadAgentCards(now = new Date()): Promise<AgentCard[]> {
  const db = createServiceClient()
  const since = mskDayStart(now).toISOString()
  const [raw, drafts, pending] = await Promise.all([
    loadRaw(OWNER_AGENTS.map(a => a.key), now),
    db.from('ivan_shadow_drafts').select('*', { count: 'exact', head: true }).gte('created_at', since),
    db.from('ai_recommendations').select('id', { count: 'exact', head: true }).eq('status', 'new'),
  ])
  return OWNER_AGENTS.map(def => {
    const c = card(def, raw, now)
    if (def.key === 'ivan') c.drafts = drafts.count
    if (def.key === 'recommendations') c.pending = pending.count
    if (def.cronJob) {
      const last = raw.crons.get(def.cronJob)?.last_ok_at
      c.ranToday = !!last && Date.parse(last) >= Date.parse(since)
    }
    if (def.key === 'ceo' && !raw.settings.get(def.key)?.memory?.weekly_comparison) {
      c.lastAction = 'Новая недельная сверка появится после первого запуска.'
    }
    return c
  })
}

export async function loadAgentDetail(key: string, now = new Date()): Promise<AgentDetail | null> {
  const def = AGENT_BY_KEY[key]
  if (!def) return null
  const raw = await loadRaw([key], now)
  const c = card(def, raw, now)
  const s = raw.settings.get(key)
  const toTime = (iso: string) => {
    const d = new Date(Date.parse(iso) + 3 * 3_600_000)
    return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
  }
  const today = raw.logs.filter(l => l.agent_key === key).map(l => ({
    time: toTime(l.ran_at), icon: l.icon || LEVEL_ICON[l.level] || 'ℹ️', level: l.level, message: l.message,
  }))
  const dayStart = mskDayStart(now)
  const { data: past } = await createServiceClient().from('agent_logs').select('level, icon, message, ran_at')
    .eq('agent_key', key).lt('ran_at', dayStart.toISOString())
    .gte('ran_at', new Date(dayStart.getTime() - 14 * 86_400_000).toISOString())
    .order('ran_at', { ascending: false }).limit(80)
  const toDay = (iso: string) => {
    const d = new Date(Date.parse(iso) + 3 * 3_600_000)
    return `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}`
  }
  const history = ((past ?? []) as { level: string; icon: string | null; message: string; ran_at: string }[]).map(l => ({
    day: toDay(l.ran_at), time: toTime(l.ran_at), icon: l.icon || LEVEL_ICON[l.level] || 'ℹ️', level: l.level, message: l.message,
  }))
  const planned: string[] = []
  if (def.schedule) planned.push(def.schedule)
  if (def.crons) for (const d of nextRuns(def.crons, now, 3)) planned.push(`Запуск по расписанию — ${mskLabel(d, now)} (МСК)`)
  if (c.plan) planned.push(c.plan)
  if (def.kind === 'on-demand' && !planned.length) planned.push('Работает, когда его вызывают — своего расписания нет')
  if (def.kind === 'claude-code' && !c.plan) planned.push('План не записан. Агент пишет его сам: node scripts/agent-report.mjs ' + key + ' plan "…"')
  const memory = Object.fromEntries(Object.entries(s?.memory ?? {}).filter(([k, v]) => k !== 'plan' && (v === null || typeof v !== 'object')))
  return {
    ...c, def,
    enabled: def.kind === 'background' && def.status === 'agent_settings' ? (s?.enabled ?? null) : null,
    isRunning: !!s?.is_running,
    totalRuns: s?.total_runs ?? 0,
    today, history, planned, memory,
    ivanToday: def.status === 'ivan' && raw.ivan
      ? { replies: raw.ivan.replies, handovers: raw.ivan.handovers, errors: raw.ivan.errors } : undefined,
    pendingApprovals: key === 'catalog' && Array.isArray(s?.memory?.pending_approvals)
      ? (s!.memory!.pending_approvals as Record<string, unknown>[]) : undefined,
  }
}
