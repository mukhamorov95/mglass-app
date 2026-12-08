'use client'

// Все ИИ-агенты M-Glass на одном экране. Список и функции — из lib/agents/registry.ts,
// статус и «сделано сегодня» — /api/admin/agents. Нажатие на агента — его карточка.

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { AGENTS, KIND_LABEL, missingLinks, type AgentKind } from '@/lib/agents/registry'
import type { AgentCard } from '@/lib/agents/load'
import { STATE_STYLE } from './stateStyle'
import Automations from './Automations'

const KINDS: AgentKind[] = ['background', 'on-demand', 'claude-code']

export default function AgentsPage() {
  const [cards, setCards] = useState<Record<string, AgentCard>>({})
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/agents', { cache: 'no-store' })
      const data = await res.json()
      if (!data.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
      setCards(Object.fromEntries((data.agents as AgentCard[]).map(c => [c.key, c])))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
    const t = setInterval(load, 60_000)
    return () => clearInterval(t)
  }, [load])

  const list = Object.values(cards)
  const count = (st: string) => list.filter(c => c.status.state === st).length

  return (
    <div className="min-h-screen bg-[#f7f7f6]">
      <div className="max-w-5xl mx-auto px-4 py-4">
        <div className="flex items-start justify-between mb-4 gap-3">
          <div>
            <h1 className="text-base font-semibold text-[#111110]">ИИ-агенты M-Glass</h1>
            <p className="text-xs text-[#9a9a95] mt-0.5">
              {AGENTS.length} агентов, у каждого одна функция.
              {!loading && <> Работают: {count('ok')} · молчат: {count('stale') + count('unknown')} · ошибки: {count('error')} · выключены: {count('off')}</>}
            </p>
          </div>
          <button onClick={load}
            className="h-7 px-2.5 rounded-lg text-[11px] border border-[#e8e8e5] text-[#6b6b66] hover:bg-white">
            ↻ Обновить
          </button>
        </div>

        {error && <p className="mb-3 text-xs text-red-600">Не удалось загрузить статусы: {error}</p>}

        {KINDS.map(kind => (
          <section key={kind} className="mb-6">
            <p className="text-[11px] font-semibold text-[#a8a8a3] uppercase tracking-wide mb-2">{KIND_LABEL[kind]}</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {AGENTS.filter(a => a.kind === kind).map(def => {
                const c = cards[def.key]
                const st = STATE_STYLE[c?.status.state ?? 'unknown']
                const gaps = missingLinks(def.formula)
                return (
                  <Link key={def.key} href={`/admin/agents/${def.key}`}
                    className="block bg-white rounded-xl border border-[#e8e8e5] hover:border-[#c8c8c4] px-4 py-3 transition-colors">
                    <div className="flex items-start gap-3">
                      <span className="text-2xl leading-none mt-0.5">{def.emoji}</span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-semibold text-[#111110]">{def.name}</p>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${st.badge}`}>
                            {loading ? '…' : st.label}
                          </span>
                          {def.writesOutside && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">пишет наружу</span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#6b6b66] mt-0.5 leading-snug">{def.role}</p>
                        {c && (
                          <p className="text-[10px] text-[#9a9a95] mt-1.5 leading-snug">
                            {c.status.reason}
                            {' · '}сегодня: {c.todayCount}
                            {c.nextRun && <> · дальше: {c.nextRun}</>}
                          </p>
                        )}
                        {gaps.length > 0 && (
                          <p className="text-[10px] text-red-500 mt-1">Нет звена: {gaps.map(g => ({ model: 'модель', instruction: 'инструкция', tools: 'инструменты', loop: 'цикл', memory: 'память', check: 'проверка' }[g])).join(', ')}</p>
                        )}
                      </div>
                      <span className="text-[#c8c8c4] text-sm mt-1">›</span>
                    </div>
                  </Link>
                )
              })}
            </div>
          </section>
        ))}

        <Automations />

        <p className="text-[10px] text-[#9a9a95] leading-relaxed">
          Список агентов и их функции — в lib/agents/registry.ts. Агенты Claude Code отчитываются сюда сами:
          node scripts/agent-report.mjs &lt;агент&gt; start|done|plan|error «текст».
        </p>
      </div>
    </div>
  )
}
