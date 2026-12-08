'use client'

import Link from 'next/link'
import { useState, useEffect, useCallback } from 'react'
import LiveHealthPanel, { type LiveHealth } from '@/components/admin/LiveHealthPanel'
import { createClient } from '@/lib/supabase-browser'
import {
  runChecks, INITIAL_CHECKS, ISSUE_META, STATUS_ICON, STATUS_COLOR, STATUS_BG,
  SEVERITY_LABEL, SEVERITY_COLOR, FIX_ACTION_LABEL, LOG_KEY,
  type CheckResult, type CheckStatus, type FixStatus, type IssueMeta, type FixLogEntry, type Severity,
} from '@/lib/healthCheckRunner'

// ── IssueCard ─────────────────────────────────────────────────────────────────

function IssueCard({
  check,
  meta,
  fixState,
  canFix,
  onFix,
  onIgnore,
}: {
  check: CheckResult
  meta: IssueMeta
  fixState: { status: FixStatus; message?: string }
  canFix: boolean
  onFix: (checkId: string, fixId: string, checkName: string, before: string) => Promise<void>
  onIgnore: (checkId: string) => void
}) {
  const [showInstruction, setShowInstruction] = useState(false)

  const borderColor = check.status === 'error' ? 'border-red-200' : 'border-amber-200'
  const headerBg    = check.status === 'error' ? 'bg-red-50'      : 'bg-amber-50'

  return (
    <div className={`rounded-xl border overflow-hidden ${borderColor}`}>
      {/* Header */}
      <div className={`px-5 py-3 flex items-start justify-between gap-3 ${headerBg}`}>
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <span className={`text-[15px] font-bold flex-shrink-0 mt-0.5 ${STATUS_COLOR[check.status]}`}>
            {STATUS_ICON[check.status]}
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-[#1a1a18]">{check.name}</p>
            <p className="text-[11px] text-[#8a8a85] mt-0.5">{check.module}</p>
          </div>
        </div>
        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full flex-shrink-0 whitespace-nowrap ${SEVERITY_COLOR[meta.severity]}`}>
          {SEVERITY_LABEL[meta.severity]}
        </span>
      </div>

      {/* Body */}
      <div className="px-5 py-4 bg-white space-y-3">
        {check.detail && (
          <div>
            <p className="text-[10px] font-semibold text-[#9a9a95] uppercase tracking-wide mb-1">Описание</p>
            <p className={`text-[12px] ${check.status === 'error' ? 'text-red-700' : 'text-amber-700'}`}>
              {check.detail}
            </p>
          </div>
        )}
        <div>
          <p className="text-[10px] font-semibold text-[#9a9a95] uppercase tracking-wide mb-1">Причина</p>
          <p className="text-[12px] text-[#3a3a38]">{meta.cause}</p>
        </div>
        <div>
          <p className="text-[10px] font-semibold text-[#9a9a95] uppercase tracking-wide mb-1">Влияние на систему</p>
          <p className="text-[12px] text-[#3a3a38]">{meta.impact}</p>
        </div>
        <div>
          <p className="text-[10px] font-semibold text-[#9a9a95] uppercase tracking-wide mb-1">Рекомендация</p>
          <p className="text-[12px] text-[#3a3a38]">{meta.recommendation}</p>
        </div>

        {/* Instruction panel */}
        {meta.instruction && showInstruction && (
          <div className="mt-1 rounded-lg bg-[#f7f7f4] border border-[#e8e8e5] p-4">
            <p className="text-[11px] font-semibold text-[#4a4a46] mb-3">Инструкция по исправлению</p>
            <div className="space-y-2">
              {(
                [
                  ['Где исправить',           meta.instruction.where],
                  ['Какие поля проверить',     meta.instruction.fields],
                  ['Какие данные нужны',       meta.instruction.data],
                  ['Кто должен исправить',     meta.instruction.who],
                  ['Как проверить результат',  meta.instruction.verify],
                ] as [string, string][]
              ).map(([label, value]) => (
                <div key={label} className="grid grid-cols-[150px_1fr] gap-2 items-start">
                  <span className="text-[10px] text-[#8a8a85] font-medium pt-0.5">{label}</span>
                  <span className="text-[11px] text-[#2a2a28]">{value}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Fix result message */}
        {fixState.message && fixState.status !== 'idle' && (
          <div className={`rounded-lg px-4 py-2.5 text-[12px] font-medium ${
            fixState.status === 'fixed'  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
            fixState.status === 'failed' ? 'bg-red-50 text-red-700 border border-red-200' :
                                           'bg-blue-50 text-blue-700 border border-blue-200'
          }`}>
            {fixState.status === 'fixing' && '⟳ '}
            {fixState.status === 'fixed'  && '✓ '}
            {fixState.status === 'failed' && '✕ '}
            {fixState.message}
          </div>
        )}
      </div>

      {/* Footer actions */}
      <div className="px-5 py-3 bg-[#fafaf8] border-t border-[#f0f0ec] flex items-center gap-2 flex-wrap">
        {/* Status badge */}
        {fixState.status === 'fixing' && (
          <span className="text-[11px] text-blue-600 font-medium">Исправляется...</span>
        )}
        {fixState.status === 'fixed' && (
          <span className="text-[11px] text-emerald-600 font-semibold">✓ Исправлено</span>
        )}
        {fixState.status === 'failed' && (
          <span className="text-[11px] text-red-600 font-semibold">✕ Не удалось исправить</span>
        )}

        <div className="ml-auto flex items-center gap-2">
          {/* Auto-fix button — admin/ceo only */}
          {canFix && meta.autoFixId && fixState.status !== 'fixed' && fixState.status !== 'fixing' && (
            <button
              onClick={() => onFix(check.id, meta.autoFixId!, check.name, check.detail ?? '')}
              className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-[#111110] text-white hover:bg-[#27272a] active:bg-[#3f3f46] transition-colors"
            >
              Исправить автоматически
            </button>
          )}

          {/* Show instruction toggle */}
          {meta.instruction && (
            <button
              onClick={() => setShowInstruction(v => !v)}
              className="px-3 py-1.5 rounded-lg text-[11px] font-semibold border border-[#d8d8d4] text-[#4a4a46] hover:bg-[#f0f0ec] transition-colors"
            >
              {showInstruction ? 'Скрыть инструкцию' : 'Показать инструкцию'}
            </button>
          )}

          {/* Ignore */}
          {fixState.status !== 'fixed' && (
            <button
              onClick={() => onIgnore(check.id)}
              className="px-2 py-1.5 rounded-lg text-[11px] text-[#9a9a95] hover:text-[#5a5a55] transition-colors"
            >
              Игнорировать
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// ── FixLogSection ─────────────────────────────────────────────────────────────

function FixLogSection({ entries, onClear }: { entries: FixLogEntry[]; onClear: () => void }) {
  if (!entries.length) return null

  return (
    <div className="mt-8">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-[13px] font-semibold text-[#4b4b47]">Журнал исправлений</h2>
        <button
          onClick={onClear}
          className="text-[11px] text-[#9a9a95] hover:text-[#5a5a55] transition-colors"
        >
          Очистить
        </button>
      </div>
      <div className="bg-white rounded-xl border border-[#e8e8e5] overflow-hidden">
        <div className="divide-y divide-[#f5f5f3]">
          {[...entries].reverse().map(entry => (
            <div key={entry.id} className="px-4 py-3 flex items-start gap-4">
              <div className="flex-shrink-0 w-[72px]">
                <p className="text-[10px] text-[#9a9a95]">
                  {new Date(entry.ts).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' })}
                </p>
                <p className="text-[10px] text-[#9a9a95]">
                  {new Date(entry.ts).toLocaleTimeString('ru-RU', { timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[12px] font-medium text-[#2a2a28]">{entry.checkName}</p>
                <p className="text-[11px] text-[#6a6a65] mt-0.5">{entry.action}</p>
                {entry.before && (
                  <p className="text-[10px] text-[#9a9a95] mt-0.5">Было: {entry.before}</p>
                )}
                {entry.after && (
                  <p className={`text-[11px] mt-0.5 ${entry.result === 'success' ? 'text-emerald-600' : 'text-red-600'}`}>
                    → {entry.after}
                  </p>
                )}
              </div>
              <div className="flex-shrink-0 text-right">
                <span className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                  entry.result === 'success'
                    ? 'bg-emerald-100 text-emerald-700'
                    : 'bg-red-100 text-red-700'
                }`}>
                  {entry.result === 'success' ? 'Успешно' : 'Ошибка'}
                </span>
                {entry.userEmail && (
                  <p className="text-[9px] text-[#9a9a95] mt-1">{entry.userEmail.split('@')[0]}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function HealthCheckPage() {
  const [checks, setChecks] = useState<CheckResult[]>(
    INITIAL_CHECKS.map(c => ({ ...c, status: 'pending' as CheckStatus })),
  )
  const [running, setRunning]     = useState(false)

  // «Всё ли работает»: живые проверки интеграций (AI, AmoCRM, Wazzup, кроны)
  const [live, setLive]               = useState<LiveHealth>(null)
  const [liveLoading, setLiveLoading] = useState(false)
  const loadLive = useCallback(async () => {
    setLiveLoading(true)
    try {
      const r = await fetch('/api/admin/live-health')
      const j = await r.json().catch(() => null)
      setLive(r.ok && j ? j : { error: j?.error ?? `ошибка ${r.status}` })
    } catch (e) { setLive({ error: e instanceof Error ? e.message : String(e) }) }
    finally { setLiveLoading(false) }
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void loadLive() }, [loadLive])
  const [done, setDone]           = useState(false)
  const [startedAt, setStartedAt] = useState<Date | null>(null)

  const [canFix, setCanFix]       = useState(false)
  const [userEmail, setUserEmail] = useState('')

  const [fixStates, setFixStates] = useState<Record<string, { status: FixStatus; message?: string }>>({})
  const [ignoredIds, setIgnoredIds] = useState<Set<string>>(new Set())
  const [fixLog, setFixLog]       = useState<FixLogEntry[]>([])

  // Load fix log — DB first, localStorage as fallback
  useEffect(() => {
    fetch('/api/admin/health-fix-log')
      .then(r => r.ok ? r.json() : null)
      .then(rows => {
        if (rows && rows.length > 0) {
          setFixLog(rows.map((r: Record<string, string>) => ({
            id: r.id, ts: r.applied_at, userEmail: r.applied_by ?? '',
            checkName: r.fix_name, action: r.fix_name,
            result: 'success' as const, before: r.before ?? '', after: '',
          })))
        } else {
          try {
            const raw = localStorage.getItem(LOG_KEY)
            if (raw) setFixLog(JSON.parse(raw))
          } catch {}
        }
      })
      .catch(() => {
        try {
          const raw = localStorage.getItem(LOG_KEY)
          if (raw) setFixLog(JSON.parse(raw))
        } catch {}
      })
  }, [])

  // Resolve current user role
  useEffect(() => {
    const sb = createClient()
    sb.auth.getUser().then(({ data: { user } }) => {
      if (!user) return
      setUserEmail(user.email ?? '')
      sb.from('users')
        .select('role')
        .eq('id', user.id)
        .single()
        .then(({ data }) => {
          if (data?.role === 'admin' || data?.role === 'ceo') setCanFix(true)
        })
    })
  }, [])

  function updateCheck(id: string, partial: Partial<CheckResult>) {
    setChecks(prev => prev.map(c => c.id === id ? { ...c, ...partial } : c))
  }

  async function startCheck() {
    setChecks(INITIAL_CHECKS.map(c => ({ ...c, status: 'pending' as CheckStatus })))
    setRunning(true)
    setDone(false)
    setStartedAt(new Date())
    setFixStates({})
    setIgnoredIds(new Set())
    await runChecks(updateCheck)
    setRunning(false)
    setDone(true)
  }

  async function handleFix(checkId: string, fixId: string, checkName: string, before: string) {
    setFixStates(prev => ({
      ...prev,
      [checkId]: { status: 'fixing', message: 'Выполняется автоматическое исправление...' },
    }))
    try {
      const res  = await fetch('/api/admin/health-check/fix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fixId }),
      })
      const json = await res.json()

      if (!res.ok || json.error) {
        const msg = json.error ?? json.message ?? 'Неизвестная ошибка'
        setFixStates(prev => ({ ...prev, [checkId]: { status: 'failed', message: msg } }))
        appendLog({ checkName, action: FIX_ACTION_LABEL[fixId] ?? fixId, result: 'fail', before, after: msg })
        return
      }

      const afterMsg = json.message ?? 'Исправлено'
      setFixStates(prev => ({ ...prev, [checkId]: { status: 'fixed', message: afterMsg } }))
      appendLog({ checkName, action: FIX_ACTION_LABEL[fixId] ?? fixId, result: 'success', before, after: afterMsg })
    } catch (e) {
      const msg = String(e)
      setFixStates(prev => ({ ...prev, [checkId]: { status: 'failed', message: msg } }))
      appendLog({ checkName, action: FIX_ACTION_LABEL[fixId] ?? fixId, result: 'fail', before, after: msg })
    }
  }

  function handleIgnore(checkId: string) {
    setIgnoredIds(prev => new Set([...prev, checkId]))
  }

  function appendLog(params: {
    checkName: string; action: string; result: 'success' | 'fail'; before: string; after: string
  }) {
    const entry: FixLogEntry = {
      id: Date.now().toString(),
      ts: new Date().toISOString(),
      userEmail,
      ...params,
    }
    setFixLog(prev => {
      const updated = [...prev, entry]
      try { localStorage.setItem(LOG_KEY, JSON.stringify(updated)) } catch {}
      return updated
    })
    fetch('/api/admin/health-fix-log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fix_id: entry.id,
        fix_name: entry.action,
        before: entry.before,
        applied_by: null,
      }),
    }).catch(() => {})
  }

  function clearLog() {
    setFixLog([])
    try { localStorage.removeItem(LOG_KEY) } catch {}
    fetch('/api/admin/health-fix-log', { method: 'DELETE' }).catch(() => {})
  }

  // ── Derived state ───────────────────────────────────────────────────────────

  const grouped = INITIAL_CHECKS.reduce<Record<string, string[]>>((acc, c) => {
    if (!acc[c.module]) acc[c.module] = []
    acc[c.module].push(c.id)
    return acc
  }, {})

  const byId = Object.fromEntries(checks.map(c => [c.id, c]))

  const okCount    = checks.filter(c => c.status === 'ok').length
  const warnCount  = checks.filter(c => c.status === 'warn').length
  const errorCount = checks.filter(c => c.status === 'error').length
  const total      = checks.length
  const fixedCount = Object.values(fixStates).filter(s => s.status === 'fixed').length

  const overallStatus = errorCount > 0 ? 'error' : warnCount > 0 ? 'warn' : done ? 'ok' : 'pending'

  const issues = checks.filter(
    c => (c.status === 'warn' || c.status === 'error') && !ignoredIds.has(c.id),
  ).sort((a, b) => {
    const order: Record<CheckStatus, number> = { error: 0, warn: 1, ok: 2, running: 3, pending: 4 }
    const sev: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 }
    const diff = order[a.status] - order[b.status]
    if (diff !== 0) return diff
    const ma = ISSUE_META[a.id]?.severity ?? 'low'
    const mb = ISSUE_META[b.id]?.severity ?? 'low'
    return sev[ma] - sev[mb]
  })

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div className="max-w-3xl mx-auto px-6 py-8">

      {/* Живые проверки интеграций — переехали сюда из AI Control Center */}
      <div className="mb-5">
        <LiveHealthPanel health={live} onRefresh={() => void loadLive()} loading={liveLoading} />
      </div>
      <div className="mb-5 rounded-xl bg-white border border-[#e8e8e5] px-4 py-3 flex items-center gap-3">
        <span className="text-[16px]">⚡</span>
        <p className="flex-1 text-[12px] text-[#4a4a46]">Работают ли ИИ-агенты, что сделали сегодня и рекомендации на решение — на экране «ИИ-агенты»</p>
        <Link href="/admin/agents" className="px-3 py-1.5 rounded-lg bg-[#111110] text-white text-[11px] font-semibold hover:bg-[#27272a] transition-colors flex-shrink-0">
          Открыть →
        </Link>
      </div>

      {/* Header */}
      <div className="mb-6">
        <h1 className="text-[20px] font-semibold text-[#111110]">Проверка системы</h1>
        <p className="text-[13px] text-[#8a8a85] mt-1">
          Диагностика и восстановление всех модулей платформы MGlass
        </p>
      </div>

      {/* Summary bar */}
      {done && (
        <div className={`rounded-xl border px-5 py-4 mb-6 flex items-center gap-4 ${
          overallStatus === 'ok'   ? 'bg-emerald-50 border-emerald-200' :
          overallStatus === 'warn' ? 'bg-amber-50 border-amber-200' :
                                     'bg-red-50 border-red-200'
        }`}>
          <div className={`text-3xl ${
            overallStatus === 'ok' ? 'text-emerald-500' : overallStatus === 'warn' ? 'text-amber-500' : 'text-red-500'
          }`}>
            {overallStatus === 'ok' ? '✓' : overallStatus === 'warn' ? '⚠' : '✕'}
          </div>
          <div className="flex-1">
            <p className={`text-[15px] font-semibold ${
              overallStatus === 'ok' ? 'text-emerald-800' : overallStatus === 'warn' ? 'text-amber-800' : 'text-red-800'
            }`}>
              {overallStatus === 'ok'   ? 'Система работает нормально' :
               overallStatus === 'warn' ? 'Есть предупреждения' :
                                          'Обнаружены ошибки'}
            </p>
            <p className="text-[12px] text-[#6b6b66] mt-0.5">
              {okCount} ОК · {warnCount} предупреждений · {errorCount} ошибок · всего {total} проверок
              {fixedCount > 0 && ` · ${fixedCount} исправлено`}
              {startedAt && ` · ${startedAt.toLocaleTimeString('ru-RU', { timeZone: 'Europe/Moscow' })}`}
            </p>
          </div>
        </div>
      )}

      {/* Run button */}
      <button
        onClick={startCheck}
        disabled={running}
        className={`w-full h-12 rounded-xl text-[14px] font-semibold transition-colors mb-8 ${
          running
            ? 'bg-[#f0f0ec] text-[#9a9a95] cursor-not-allowed'
            : 'bg-[#111110] text-white hover:bg-[#27272a] active:bg-[#3f3f46]'
        }`}
      >
        {running ? '⟳  Проверка...' : done ? 'Запустить проверку повторно' : 'Запустить проверку системы'}
      </button>

      {/* ── Issues panel ──────────────────────────────────────────────────── */}
      {done && issues.length > 0 && (
        <div className="mb-8">
          <div className="flex items-center gap-2 mb-4">
            <h2 className="text-[14px] font-semibold text-[#2a2a28]">Ошибки и предупреждения</h2>
            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
              errorCount > 0 ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'
            }`}>
              {issues.length}
            </span>
            {!canFix && (
              <span className="text-[11px] text-[#9a9a95] ml-2">
                Автоисправление доступно только администратору
              </span>
            )}
          </div>
          <div className="space-y-3">
            {issues.map(check => {
              const meta = ISSUE_META[check.id]
              if (!meta) return null
              return (
                <IssueCard
                  key={check.id}
                  check={check}
                  meta={meta}
                  fixState={fixStates[check.id] ?? { status: 'idle' }}
                  canFix={canFix}
                  onFix={handleFix}
                  onIgnore={handleIgnore}
                />
              )
            })}
          </div>

          {/* Re-run button after fixes */}
          {fixedCount > 0 && (
            <button
              onClick={startCheck}
              className="mt-4 w-full h-10 rounded-xl text-[13px] font-semibold border border-[#d8d8d4] text-[#4a4a46] hover:bg-[#f0f0ec] transition-colors"
            >
              Запустить проверку повторно
            </button>
          )}
        </div>
      )}

      {/* All OK message */}
      {done && issues.length === 0 && errorCount === 0 && warnCount === 0 && (
        <div className="mb-8 rounded-xl bg-emerald-50 border border-emerald-200 px-5 py-4 text-center">
          <p className="text-[13px] text-emerald-700 font-medium">
            Проблем не обнаружено — система работает нормально
          </p>
        </div>
      )}

      {/* ── Checks by module ──────────────────────────────────────────────── */}
      <div className="space-y-4">
        {Object.entries(grouped).map(([module, ids]) => {
          const moduleChecks = ids.map(id => byId[id]).filter(Boolean)
          const modError = moduleChecks.some(c => c.status === 'error')
          const modWarn  = moduleChecks.some(c => c.status === 'warn')
          const modOk    = moduleChecks.every(c => c.status === 'ok')
          const modRun   = moduleChecks.some(c => c.status === 'running')
          const badge = modRun ? 'running' : modError ? 'error' : modWarn ? 'warn' : modOk ? 'ok' : 'pending'

          return (
            <div key={module} className="bg-white rounded-xl border border-[#e8e8e5] overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-[#f2f2f0] bg-[#fafaf8]">
                <span className="text-[12px] font-semibold text-[#4b4b47] uppercase tracking-wide">
                  {module}
                </span>
                <span className={`text-[11px] font-mono font-bold ${STATUS_COLOR[badge]}`}>
                  {STATUS_ICON[badge]}{' '}
                  {badge === 'running' ? 'проверка...' :
                   badge === 'ok'      ? 'ок' :
                   badge === 'warn'    ? 'предупреждение' :
                   badge === 'error'   ? 'ошибка' : '—'}
                </span>
              </div>

              <div className="divide-y divide-[#f5f5f3]">
                {moduleChecks.map(c => (
                  <div key={c.id} className={`flex items-start gap-3 px-4 py-3 ${STATUS_BG[c.status]} transition-colors`}>
                    <span className={`text-[13px] font-bold mt-0.5 flex-shrink-0 ${STATUS_COLOR[c.status]}`}>
                      {STATUS_ICON[c.status]}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[12px] font-medium text-[#2a2a28]">{c.name}</span>
                        {c.ms != null && (
                          <span className="text-[10px] text-[#c0c0bc] font-mono">{c.ms}ms</span>
                        )}
                        {fixStates[c.id]?.status === 'fixed' && (
                          <span className="text-[10px] text-emerald-600 font-semibold">✓ исправлено</span>
                        )}
                      </div>
                      {c.detail && (
                        <p className={`text-[11px] mt-0.5 ${
                          c.status === 'error' ? 'text-red-600' :
                          c.status === 'warn'  ? 'text-amber-600' :
                                                 'text-[#6b6b66]'
                        }`}>
                          {c.detail}
                        </p>
                      )}
                      {c.hint && (
                        <p className="text-[11px] text-[#9a9a95] mt-0.5 italic">{c.hint}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )
        })}
      </div>

      {/* Fix log */}
      <FixLogSection entries={fixLog} onClear={clearLog} />

      {/* Legend */}
      <div className="mt-8 flex gap-4 text-[11px] text-[#9a9a95]">
        <span className="text-emerald-600 font-semibold">✓ Работает</span>
        <span className="text-amber-500 font-semibold">⚠ Предупреждение</span>
        <span className="text-red-500 font-semibold">✕ Ошибка</span>
      </div>

    </div>
  )
}
