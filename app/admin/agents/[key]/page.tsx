'use client'

// Карточка одного агента: работает ли, что сделал сегодня, что запланировано,
// из чего собран (модель + инструкция + инструменты + цикл + память + проверка).

import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'
import { FORMULA_LABEL, type AgentFormula } from '@/lib/agents/registry'
import type { AgentDetail } from '@/lib/agents/load'
import { STATE_STYLE } from '../stateStyle'
import RecommendationsDesk from '@/components/admin/RecommendationsDesk'

const RUNNABLE = new Set(['ceo', 'revenue', 'production', 'catalog'])

function levelColor(level: string) {
  if (level === 'success') return 'text-emerald-600'
  if (level === 'error') return 'text-red-500'
  if (level === 'warn') return 'text-amber-600'
  if (level === 'skip' || level === 'idle') return 'text-gray-400'
  return 'text-[#4b4b47]'
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-xl border border-[#e8e8e5] px-4 py-3 mb-3">
      <p className="text-[11px] font-semibold text-[#a8a8a3] uppercase tracking-wide mb-2">{title}</p>
      {children}
    </div>
  )
}

export default function AgentDetailPage() {
  const { key } = useParams<{ key: string }>()
  const [a, setA] = useState<AgentDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/agents/${key}`, { cache: 'no-store' })
      const data = await res.json()
      if (!data.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
      setA(data.agent as AgentDetail)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [key])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
    const t = setInterval(load, 30_000)
    return () => clearInterval(t)
  }, [load])

  async function toggle() {
    if (!a || a.enabled === null) return
    setBusy(true)
    await fetch(`/api/admin/agents/${key}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !a.enabled }),
    })
    await load()
    setBusy(false)
  }

  async function runNow() {
    setBusy(true)
    setNote(null)
    try {
      const res = await fetch(`/api/agents/run/${key}`, { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      setNote(data.ok === false ? `Не получилось: ${data.error ?? res.status}` : data.skipped ? 'Пропущен: агент выключен' : 'Запущен')
    } catch (e) {
      setNote(String(e))
    }
    await load()
    setBusy(false)
  }

  async function uploadPdf(file: File) {
    setBusy(true)
    setNote(null)
    const form = new FormData()
    form.append('file', file)
    const res = await fetch('/api/agents/catalog/upload-pdf', { method: 'POST', body: form })
    const data = await res.json().catch(() => ({}))
    setNote(data.ok ? `Найдено ${data.found} позиций — проверьте Telegram` : `Ошибка: ${data.error ?? res.status}`)
    await load()
    setBusy(false)
  }

  async function decide(item: Record<string, unknown>, idx: number, reject: boolean) {
    const res = await fetch('/api/agents/catalog/approve', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: item.id ?? null, idx: item.id ? undefined : idx, reject }),
    })
    if (res.ok) await load()
  }

  if (error) return <div className="max-w-3xl mx-auto px-4 py-6 text-sm text-red-600">Не удалось загрузить агента: {error}</div>
  if (!a) return <div className="max-w-3xl mx-auto px-4 py-6 text-xs text-[#9a9a95]">Загрузка…</div>

  const st = STATE_STYLE[a.status.state]
  const f = a.def.formula

  return (
    <div className="min-h-screen bg-[#f7f7f6]">
      <div className="max-w-3xl mx-auto px-4 py-4">
        <Link href="/admin/agents" className="text-[11px] text-[#9a9a95] hover:text-[#4b4b47]">← Все агенты</Link>

        <div className="flex items-start gap-3 mt-2 mb-4">
          <span className="text-3xl leading-none">{a.def.emoji}</span>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base font-semibold text-[#111110]">{a.def.name}</h1>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${st.badge}`}>{st.label}</span>
            </div>
            <p className="text-xs text-[#4b4b47] mt-1">{a.status.reason}</p>
          </div>
          {a.enabled !== null && (
            <button onClick={toggle} disabled={busy} title={a.enabled ? 'Выключить' : 'Включить'}
              className={`w-11 h-6 rounded-full relative flex-shrink-0 mt-1 disabled:opacity-50 ${a.enabled ? 'bg-emerald-500' : 'bg-[#d0d0cc]'}`}>
              <div className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${a.enabled ? 'translate-x-5' : 'translate-x-0.5'}`} />
            </button>
          )}
        </div>

        <Section title="Функция">
          <p className="text-sm text-[#111110] leading-snug">{a.def.role}</p>
          {a.def.writesOutside && <p className="text-[11px] text-amber-700 mt-1">Пишет наружу — только по правилам владельца.</p>}
          {a.def.absorbed && <p className="text-[11px] text-[#6b6b66] mt-1">Забрал функции: {a.def.absorbed}.</p>}
        </Section>

        <Section title={`Сделано сегодня${a.today.length ? ` · ${a.today.length}` : ''}`}>
          {a.ivanToday && (
            <p className="text-sm text-[#111110] mb-2">
              Ответов общего бота: {a.ivanToday.replies} · передано менеджеру: {a.ivanToday.handovers}
              {a.ivanToday.errors > 0 && <span className="text-red-500"> · ошибок: {a.ivanToday.errors}</span>}
            </p>
          )}
          {a.lastAction && <p className="text-[11px] text-[#4b4b47] bg-[#f7f7f6] rounded-lg px-2.5 py-1.5 mb-2">{a.lastAction}</p>}
          {a.today.length === 0 && !a.ivanToday && <p className="text-[11px] text-[#9a9a95] italic">Сегодня отчётов не было</p>}
          <div className="space-y-0.5">
            {a.today.map((l, i) => (
              <div key={i} className="flex items-start gap-2 py-0.5">
                <span className="text-[10px] text-[#b8b8b4] w-9 font-mono flex-shrink-0 mt-px">{l.time}</span>
                <span className="text-[11px] flex-shrink-0">{l.icon}</span>
                <span className={`text-[11px] leading-snug ${levelColor(l.level)}`}>{l.message}</span>
              </div>
            ))}
          </div>
        </Section>

        <Section title={`История запусков · 14 дней${a.history.length ? ` · ${a.history.length}` : ''}`}>
          {a.history.length === 0 && <p className="text-[11px] text-[#9a9a95] italic">Раньше сегодняшнего дня отчётов не было</p>}
          <div className="space-y-0.5">
            {a.history.map((l, i) => (
              <div key={i}>
                {(i === 0 || a.history[i - 1].day !== l.day) && (
                  <p className="text-[10px] text-[#6b6b66] font-medium mt-2 first:mt-0">{l.day}</p>
                )}
                <div className="flex items-start gap-2 py-0.5">
                  <span className="text-[10px] text-[#b8b8b4] w-9 font-mono flex-shrink-0 mt-px">{l.time}</span>
                  <span className="text-[11px] flex-shrink-0">{l.icon}</span>
                  <span className={`text-[11px] leading-snug whitespace-pre-line ${levelColor(l.level)}`}>{l.message}</span>
                </div>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Запланировано">
          <ul className="space-y-1">
            {a.planned.map((p, i) => <li key={i} className="text-[12px] text-[#111110] leading-snug">• {p}</li>)}
          </ul>
        </Section>

        {a.def.key === 'recommendations' && (
          <Section title="Рекомендации на решение">
            <RecommendationsDesk />
          </Section>
        )}

        {a.pendingApprovals && a.pendingApprovals.length > 0 && (
          <Section title={`Ждут одобрения · ${a.pendingApprovals.length}`}>
            <div className="space-y-1.5">
              {a.pendingApprovals.map((item, idx) => {
                const name = String(item.name ?? item.suggestion ?? '')
                if (!name) return null
                return (
                  <div key={String(item.id ?? idx)} className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-[#111110] truncate">
                        {name}{item.category ? <span className="text-[#9a9a95] font-normal"> · {String(item.category)}</span> : null}
                      </p>
                      {item.reason ? <p className="text-[10px] text-[#9a9a95] truncate">{String(item.reason)}</p> : null}
                    </div>
                    <div className="flex gap-1 flex-shrink-0">
                      <button onClick={() => decide(item, idx, false)} className="h-6 px-2 rounded text-[10px] bg-emerald-50 text-emerald-700">✅</button>
                      <button onClick={() => decide(item, idx, true)} className="h-6 px-2 rounded text-[10px] bg-red-50 text-red-500">✕</button>
                    </div>
                  </div>
                )
              })}
            </div>
          </Section>
        )}

        <Section title="Как устроен">
          <div className="divide-y divide-[#f3f3f1]">
            {(Object.keys(FORMULA_LABEL) as (keyof AgentFormula)[]).map(k => (
              <div key={k} className="flex gap-3 py-1.5">
                <span className="text-[11px] text-[#9a9a95] w-24 flex-shrink-0">{FORMULA_LABEL[k]}</span>
                {f[k].trim()
                  ? <span className="text-[11px] text-[#111110] leading-snug break-words min-w-0">{f[k]}</span>
                  : <span className="text-[11px] text-red-500">нет — это долг, агент без этого звена работает вслепую</span>}
              </div>
            ))}
          </div>
          {a.totalRuns > 0 && <p className="text-[10px] text-[#9a9a95] mt-2">Всего запусков: {a.totalRuns}</p>}
        </Section>

        {(RUNNABLE.has(a.def.key) || a.def.key === 'catalog') && (
          <div className="flex items-center gap-2 flex-wrap">
            {RUNNABLE.has(a.def.key) && (
              <button onClick={runNow} disabled={busy || a.isRunning}
                className="h-8 px-3 rounded-lg text-[12px] font-medium border border-[#e8e8e5] bg-white text-[#4b4b47] disabled:opacity-40">
                {a.isRunning ? 'Работает…' : '▶ Запустить сейчас'}
              </button>
            )}
            {a.def.key === 'catalog' && (
              <label className={`h-8 px-3 rounded-lg text-[12px] font-medium border border-[#e8e8e5] bg-white text-[#4b4b47] flex items-center cursor-pointer ${busy ? 'opacity-40 pointer-events-none' : ''}`}>
                📄 Загрузить прайс
                <input type="file" accept=".pdf" className="hidden"
                  onChange={e => { const file = e.target.files?.[0]; if (file) uploadPdf(file); e.target.value = '' }} />
              </label>
            )}
            {note && <span className="text-[11px] text-[#6b6b66]">{note}</span>}
          </div>
        )}
      </div>
    </div>
  )
}
