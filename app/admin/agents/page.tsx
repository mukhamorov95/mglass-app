'use client'

import { useEffect, useState, useCallback } from 'react'
import { createClient } from '@/lib/supabase-browser'
import { loadJson } from '@/lib/toast'
import { ROLE, JOB, HEADS, ago, cronState, type Cron } from '@/lib/ai/agentsCatalog'
import {
  MgRoot, Avatar, Badge, Button, Chip, Drawer, Kpi, PageHeader, Panel, Proto, Skeleton, Switch, Timeline, Empty,
  IconAlert, Spark, type Tone,
} from '@/components/mg'

// Командный центр ИИ (дизайн-система M-Glass OS, вариант C; маршрут docs/design/OS_DESIGN_ROUTE.md, этап Д2).
// Поведение то же, что было: переключатель пишет agent_settings.enabled, «Запустить» — POST /api/agents/run/<key>,
// прайс PDF и одобрение позиций — API каталога. Новое только чтение: автоматизации из cron_runs.

type AgentSetting = {
  id: number
  agent_key: string
  name: string
  description: string | null
  enabled: boolean
  is_running: boolean
  schedule: string | null
  config: Record<string, unknown>
  memory: Record<string, unknown>
  last_run_at: string | null
  last_action_text: string | null
  total_runs: number
  updated_at: string
}

type AgentLog = {
  id: number
  agent_key: string
  level: string
  icon: string
  message: string
  meta: Record<string, unknown> | null
  ran_at: string
}

type PendingApproval = { id?: string; name?: string; suggestion?: string; category?: string; cost_price?: number; unit?: string; reason?: string; source?: string }

const hm = (iso: string) => new Date(iso).toLocaleTimeString('ru-RU', { timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit' })
const logTone = (level: string): Tone => level === 'error' ? 'red' : level === 'warn' ? 'orange' : level === 'success' ? 'green' : 'plain'
const DOT: Record<'ok' | 'error' | 'stale', string> = { ok: 'var(--mg-green)', error: 'var(--mg-red)', stale: 'var(--mg-orange)' }

export default function AgentsPage() {
  const [agents, setAgents]       = useState<AgentSetting[]>([])
  const [logs, setLogs]           = useState<AgentLog[]>([])
  const [crons, setCrons]         = useState<Cron[] | null>(null)
  const [cronErr, setCronErr]     = useState<string | null>(null)
  const [loading, setLoading]     = useState(true)
  const [running, setRunning]     = useState<Record<string, boolean>>({})
  const [toggling, setToggling]   = useState<Record<string, boolean>>({})
  const [uploading, setUploading] = useState(false)
  const [uploadResult, setUploadResult] = useState<string | null>(null)
  const [lastRefresh, setLastRefresh] = useState(new Date())
  const [openKey, setOpenKey]     = useState<string | null>(null)

  const load = useCallback(async () => {
    const sb = createClient()
    const todayStart = new Date()
    todayStart.setHours(0, 0, 0, 0)
    const [{ data: a }, { data: l }, c] = await Promise.all([
      sb.from('agent_settings').select('*').order('id'),
      sb.from('agent_logs').select('*')
        .gte('ran_at', todayStart.toISOString())
        .order('ran_at', { ascending: false })
        .limit(100),
      loadJson<{ crons: Cron[] }>('/api/admin/agents/crons', { cache: 'no-store' }),
    ])
    setAgents((a ?? []) as AgentSetting[])
    setLogs((l ?? []) as AgentLog[])
    if (c.error !== null) setCronErr(c.error); else { setCronErr(null); setCrons(c.data.crons) }
    setLastRefresh(new Date())
    setLoading(false)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
    const interval = setInterval(load, 30_000)
    return () => clearInterval(interval)
  }, [load])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpenKey(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  async function toggle(agent: AgentSetting) {
    setToggling(p => ({ ...p, [agent.agent_key]: true }))
    const sb = createClient()
    await sb.from('agent_settings')
      .update({ enabled: !agent.enabled, updated_at: new Date().toISOString() })
      .eq('agent_key', agent.agent_key)
    await load()
    setToggling(p => ({ ...p, [agent.agent_key]: false }))
  }

  async function uploadPdf(file: File) {
    setUploading(true)
    setUploadResult(null)
    try {
      const form = new FormData()
      form.append('file', file)
      const res  = await fetch('/api/agents/catalog/upload-pdf', { method: 'POST', body: form })
      const data = await res.json()
      if (data.ok) {
        setUploadResult(`Найдено ${data.found} позиций — проверь Telegram`)
        await load()
      } else {
        setUploadResult(`Ошибка: ${data.error ?? 'не удалось'}`)
      }
    } catch {
      setUploadResult('Не удалось загрузить файл')
    }
    setUploading(false)
  }

  async function runNow(agent: AgentSetting) {
    setRunning(p => ({ ...p, [agent.agent_key]: true }))
    try {
      const res = await fetch(`/api/agents/run/${agent.agent_key}`, { method: 'POST' })
      const data = await res.json()
      await load()
      if (!data.ok && !data.skipped) console.warn('agent run:', data)
    } catch (e) {
      console.error(e)
    }
    setRunning(p => ({ ...p, [agent.agent_key]: false }))
  }

  async function approve(item: PendingApproval, idx: number, reject: boolean) {
    const res = await fetch('/api/agents/catalog/approve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: item.id ?? null, idx: item.id ? undefined : idx, reject }),
    })
    if (res.ok) await load()
  }

  if (loading) return (
    <MgRoot theme="light" className="min-h-screen px-6 py-5">
      <div role="status" aria-label="Загружаю ИИ-команду">
        <Skeleton w={260} h={26} /><div className="mt-2"><Skeleton w={420} h={12} /></div>
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} h={84} r={14} />)}</div>
        <div className="mt-5"><Skeleton h={300} r={14} /></div>
      </div>
    </MgRoot>
  )

  const now = lastRefresh.getTime()
  const activeCount  = agents.filter(a => a.enabled).length
  const runningCount = agents.filter(a => a.is_running).length
  const sorted = [...agents].sort((a, b) => Number(b.enabled) - Number(a.enabled) || (b.last_run_at ?? '').localeCompare(a.last_run_at ?? ''))
  const cronRows = (crons ?? []).map(c => ({ ...c, st: cronState(c, now) })).sort((a, b) => (a.st === b.st ? 0 : a.st === 'error' ? -1 : b.st === 'error' ? 1 : a.st === 'stale' ? -1 : 1))
  const bad = cronRows.filter(c => c.st !== 'ok')
  const errToday = logs.filter(l => l.level === 'error').length
  const pendingOf = (a: AgentSetting) => (a.agent_key === 'catalog' ? ((a.memory?.pending_approvals as PendingApproval[]) ?? []).filter(x => x.name ?? x.suggestion) : [])
  const pendingAll = agents.reduce((n, a) => n + pendingOf(a).length, 0)
  const open = agents.find(a => a.agent_key === openKey) ?? null

  return (
    <MgRoot theme="light" className="relative min-h-screen">
      <div className="mx-auto max-w-[1280px] px-4 py-5 md:px-6">
        <PageHeader title="Командный центр ИИ"
          sub={`${activeCount} из ${agents.length} агентов включены${runningCount ? ` · ${runningCount} работает сейчас` : ''}`}
          right={<div className="flex items-center gap-2"><span className="hidden text-[11px] text-[var(--mg-label3)] sm:inline">обновлено {hm(lastRefresh.toISOString())}</span><Button size="s" onClick={load}>Обновить</Button></div>} />

        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Агентов включено" value={`${activeCount} из ${agents.length}`} sub={runningCount ? `${runningCount} работает сейчас` : 'сейчас никто не работает'} />
          <Kpi label="Автоматизаций в норме" value={crons ? `${cronRows.length - bad.length} из ${cronRows.length}` : '—'} sub={cronErr ? 'не загрузилось' : bad.length ? `${bad.length} требуют внимания` : 'все отработали'} tone={crons ? (bad.length ? 'orange' : 'green') : undefined} />
          <Kpi label="Записей в журнале сегодня" value={String(logs.length)} sub={`ошибок ${errToday}`} tone={errToday ? 'red' : undefined} />
          <Kpi label="Ждут вашего одобрения" value={String(pendingAll)} sub="позиции от наполнителя каталога" tone={pendingAll ? 'blue' : undefined} />
        </div>

        <div className="mt-5 grid gap-4 2xl:grid-cols-[minmax(0,1fr)_340px]">
          <Panel title="ИИ-сотрудники" count={agents.length}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead className="text-[11px] text-[var(--mg-label2)]"><tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-medium first:[&>th]:pl-4 last:[&>th]:pr-4"><th>Агент</th><th>Статус</th><th>Когда</th><th>Последний прогон</th><th className="text-right">Прогонов</th><th className="text-right">Вкл.</th><th /></tr></thead>
                <tbody>
                  {sorted.map(a => {
                    const r = ROLE[a.agent_key]
                    const busy = running[a.agent_key] || a.is_running
                    return (
                      <tr key={a.agent_key} onClick={() => setOpenKey(a.agent_key)} className="cursor-pointer border-t border-[var(--mg-separator)] hover:bg-[var(--mg-fill2)] [&>td]:px-3 [&>td]:py-2.5 first:[&>td]:pl-4 last:[&>td]:pr-4">
                        <td><div className="flex items-center gap-2.5"><Avatar name={a.name} size={28} strong={a.enabled} /><div className="min-w-0"><div className="font-medium">{a.name}</div><div className="truncate text-[11px] text-[var(--mg-label2)]">{r?.role ?? a.description ?? '—'}</div></div></div></td>
                        <td><AgentBadge a={a} /></td>
                        <td className="whitespace-nowrap text-[var(--mg-label2)]">{r?.when ?? a.schedule ?? 'вручную'}</td>
                        <td className="max-w-[200px]"><div>{ago(a.last_run_at, now)}</div><div className="truncate text-[11px] text-[var(--mg-label3)]">{a.last_action_text ?? '—'}</div></td>
                        <td className="text-right tabular-nums">{a.total_runs}</td>
                        <td className="text-right" onClick={e => e.stopPropagation()}><span className="inline-block origin-right scale-[.8]"><Switch on={a.enabled} label={`${a.enabled ? 'Выключить' : 'Включить'} агента ${a.name}`} disabled={toggling[a.agent_key]} onChange={() => toggle(a)} /></span></td>
                        <td className="text-right" onClick={e => e.stopPropagation()}><Button size="s" onClick={() => runNow(a)} disabled={busy}>{busy ? 'Работает…' : 'Запустить'}</Button></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel title="Требует внимания" icon={<span style={{ color: bad.length ? 'var(--mg-orange)' : 'var(--mg-green)' }}><IconAlert /></span>}>
            {cronErr && <p className="px-4 py-3 text-[12px] text-[var(--mg-red)]">Автоматизации не загрузились: {cronErr}</p>}
            {crons && bad.length === 0 && <p className="px-4 py-3 text-[12px] text-[var(--mg-label2)]">Все автоматизации отработали.</p>}
            {bad.map(c => (
              <div key={c.job} className="border-b border-[var(--mg-separator)] px-4 py-2.5 last:border-0">
                <div className="flex items-center gap-2 text-[12px] font-medium"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: DOT[c.st] }} />{JOB[c.job] ?? c.job}<span className="ml-auto whitespace-nowrap text-[11px] font-normal text-[var(--mg-label3)]">{c.st === 'error' ? `ошибка ${ago(c.last_error_at, now)}` : `не запускалась ${ago(c.last_started_at, now)}`}</span></div>
                {c.st === 'error' && c.last_error && <p className="mt-0.5 line-clamp-2 pl-4 text-[11px] text-[var(--mg-label2)]">{c.last_error.replace(/<[^>]+>/g, ' ').slice(0, 160)}</p>}
              </div>
            ))}
            {crons && (
              <>
                <h3 className="border-t border-[var(--mg-separator)] px-4 pb-1 pt-2.5 text-[11px] font-medium text-[var(--mg-label2)]">Все автоматизации</h3>
                <div className="grid grid-cols-2 gap-x-3 px-4 pb-3 lg:grid-cols-3 2xl:grid-cols-2">
                  {cronRows.filter(c => c.st === 'ok').map(c => (
                    <div key={c.job} className="flex items-center gap-1.5 py-1 text-[11px]"><span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: DOT.ok }} /><span className="truncate" title={JOB[c.job] ?? c.job}>{JOB[c.job] ?? c.job}</span><span className="ml-auto shrink-0 text-[var(--mg-label3)]">{ago(c.last_ok_at, now).replace(' назад', '')}</span></div>
                  ))}
                </div>
              </>
            )}
          </Panel>
        </div>

        <Panel title="Лента событий сегодня" count={logs.length} className="mt-4">
          {logs.length === 0 ? <div className="p-4"><Empty title="Агенты сегодня ещё не работали" /></div> : (
            <div className="mg-scroll max-h-80 divide-y divide-[var(--mg-separator)] overflow-y-auto">
              {logs.map(l => (
                <div key={l.id} className="flex items-start gap-3 px-4 py-2 text-[12px]">
                  <span className="w-10 shrink-0 tabular-nums text-[var(--mg-label3)]">{hm(l.ran_at)}</span>
                  <span className="w-36 shrink-0 truncate font-medium">{agents.find(a => a.agent_key === l.agent_key)?.name ?? l.agent_key}</span>
                  <span className="min-w-0 flex-1" style={{ color: l.level === 'error' ? 'var(--mg-red)' : l.level === 'warn' ? 'var(--mg-orange)' : undefined }}>{l.message}</span>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <h2 className="mb-2 mt-6 flex items-center gap-2 text-[13px] font-semibold"><Spark s={14} />ИИ-руководители <Proto>план · не подключены</Proto></h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {HEADS.map(h => (
            <div key={h.n} className="rounded-[14px] bg-[var(--mg-surface)] p-3.5 shadow-[var(--mg-shadowCard)]">
              <div className="flex items-start gap-2"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--mg-fill2)]"><Spark s={15} /></span><div className="min-w-0 text-[13px] font-semibold leading-[17px]">{h.n}</div></div>
              <Chips title="KPI" items={h.kpi} />
              <Chips title="Можно сам" items={h.may} tone="green" />
              <Chips title="Только с вашего «да»" items={h.ask} tone="red" />
            </div>
          ))}
        </div>
        <p className="mt-4 pb-6 text-[11px] text-[var(--mg-label3)]">Расписание и полномочия агентов выписаны из их кода и vercel.json. ИИ-руководителей и общей очереди согласований пока нет — карточки выше показывают план.</p>
      </div>

      {open && (() => {
        const r = ROLE[open.agent_key]
        const pend = pendingOf(open)
        const mem = Object.entries(open.memory ?? {}).filter(([, v]) => v !== null && typeof v !== 'object').slice(0, 8)
        const agLogs = logs.filter(l => l.agent_key === open.agent_key)
        const busy = running[open.agent_key] || open.is_running
        return (
          <div className="fixed inset-0 z-50">
            <Drawer title={open.name} sub={r?.role ?? open.description ?? '—'} lead={<Avatar name={open.name} size={28} strong={open.enabled} />} right={<AgentBadge a={open} />} onClose={() => setOpenKey(null)}
              footer={<>
                <Switch on={open.enabled} label={`${open.enabled ? 'Выключить' : 'Включить'} агента`} disabled={toggling[open.agent_key]} onChange={() => toggle(open)} />
                <span className="text-[12px] text-[var(--mg-label2)]">{open.enabled ? 'Включён' : 'Выключен'}</span>
                <div className="flex-1" />
                <Button kind="primary" onClick={() => runNow(open)} disabled={busy}>{busy ? 'Работает…' : 'Запустить сейчас'}</Button>
              </>}>
              <div className="text-[12px]">
                {r && (
                  <div className="mb-4 grid grid-cols-[110px_1fr] gap-y-2">
                    <span className="text-[var(--mg-label2)]">Расписание</span><span>{r.when}</span>
                    <span className="text-[var(--mg-label2)]">Читает</span><span className="flex flex-wrap gap-1">{r.reads.map(x => <Chip key={x}>{x}</Chip>)}</span>
                    <span className="text-[var(--mg-label2)]">Делает</span><span>{r.does}</span>
                    <span className="text-[var(--mg-label2)]">Граница</span><span className="text-[var(--mg-green)]">{r.never}</span>
                  </div>
                )}
                {open.last_action_text && <div className="mb-3 rounded-[10px] bg-[var(--mg-fill2)] px-3 py-2">{open.last_action_text}</div>}
                {mem.length > 0 && <div className="mb-4 flex flex-wrap gap-1">{mem.map(([k, v]) => <Chip key={k}>{k}: {String(v)}</Chip>)}</div>}

                {open.agent_key === 'catalog' && (
                  <div className="mb-4">
                    <h3 className="mb-2 text-[11px] font-medium text-[var(--mg-label2)]">Ждут вашего одобрения — {pend.length}</h3>
                    {pend.length === 0 && <p className="text-[var(--mg-label3)]">Нет позиций.</p>}
                    <div className="divide-y divide-[var(--mg-separator)]">
                      {pend.map((item, idx) => (
                        <div key={item.id ?? idx} className="flex items-start gap-2 py-2">
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium">{item.name ?? item.suggestion}{item.category && <span className="font-normal text-[var(--mg-label2)]"> · {item.category}</span>}{item.cost_price ? <span className="font-normal tabular-nums text-[var(--mg-label2)]"> · {Number(item.cost_price).toLocaleString('ru-RU')} ₽{item.unit ? `/${item.unit}` : ''}</span> : null}</div>
                            {item.reason && <div className="truncate text-[11px] text-[var(--mg-label3)]">{item.reason}</div>}
                          </div>
                          <Button size="s" kind="primary" onClick={() => approve(item, idx, false)}>Одобрить</Button>
                          <Button size="s" kind="ghost" onClick={() => approve(item, idx, true)}>Отклонить</Button>
                        </div>
                      ))}
                    </div>
                    <label className={`mt-2 inline-flex h-7 cursor-pointer items-center rounded-[8px] bg-[var(--mg-fill2)] px-2.5 text-[12px] font-medium hover:bg-[var(--mg-fill)] ${uploading ? 'pointer-events-none opacity-45' : ''}`}>
                      {uploading ? 'Читаю PDF…' : 'Загрузить прайс (PDF)'}
                      <input type="file" accept=".pdf" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) uploadPdf(f); e.target.value = '' }} />
                    </label>
                    {uploadResult && <span className="ml-2 text-[11px] text-[var(--mg-label2)]">{uploadResult}</span>}
                  </div>
                )}

                <h3 className="mb-2 text-[11px] font-medium text-[var(--mg-label2)]">Журнал сегодня</h3>
                {agLogs.length === 0 ? <p className="text-[var(--mg-label3)]">Сегодня ещё не запускался.</p>
                  : <Timeline items={agLogs.slice(0, 40).map(l => ({ id: l.id, tone: logTone(l.level), text: l.message, when: hm(l.ran_at) }))} />}
              </div>
            </Drawer>
          </div>
        )
      })()}
    </MgRoot>
  )
}

function AgentBadge({ a }: { a: AgentSetting }) {
  return a.is_running ? <Badge tone="blue">Работает</Badge> : a.enabled ? <Badge tone="green">Включён</Badge> : <Badge>Выключен</Badge>
}
function Chips({ title, items, tone }: { title: string; items: string[]; tone?: Tone }) {
  return <div className="mt-2.5"><div className="text-[10px] font-medium uppercase tracking-[.4px] text-[var(--mg-label3)]">{title}</div><div className="mt-1 flex flex-wrap gap-1">{items.map(i => <Chip key={i} tone={tone}>{i}</Chip>)}</div></div>
}
