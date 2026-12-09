'use client'

// Уровень сметчика, навыки и «как с ним работать» — на карточке агента /admin/agents/smetchik.
// Уровень вычисляется из живых цифр (lib/smeta/level.ts), руками не ставится.

import { useEffect, useState } from 'react'
import type { HOW_TO_USE, Progress, Skill, SmetchikMetrics } from '@/lib/smeta/level'

type Data = { metrics: SmetchikMetrics; progress: Progress; skills: Skill[]; howToUse: typeof HOW_TO_USE }

const SKILL_ICON = { yes: '✅', partial: '🟡', no: '⬜' } as const

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-xl border border-[#e8e8e5] px-4 py-3 mb-3">
      <p className="text-[11px] font-semibold text-[#a8a8a3] uppercase tracking-wide mb-2">{title}</p>
      {children}
    </div>
  )
}

export default function SmetchikProgress() {
  const [d, setD] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/admin/agents/smetchik/progress', { cache: 'no-store' })
      .then(r => r.json())
      .then(j => { if (j.ok) setD(j as Data); else setError(j.error ?? 'ошибка') })
      .catch(e => setError(String(e)))
  }, [])

  if (error) return <Box title="Уровень"><p className="text-[11px] text-red-500">Не загрузилось: {error}</p></Box>
  if (!d) return <Box title="Уровень"><p className="text-[11px] text-[#9a9a95]">Загрузка…</p></Box>

  const { progress: p, metrics: m } = d
  const max = p.levels.length
  return (
    <>
      <Box title="Как работать со сметчиком">
        {m.queue > 0 && (
          <p className="text-[12px] text-amber-700 bg-amber-50 rounded-lg px-2.5 py-1.5 mb-2">
            В очереди {m.queue} {m.queue === 1 ? 'сделка' : m.queue < 5 ? 'сделки' : 'сделок'} — напишите сметчику в Claude «посчитай очередь».
          </p>
        )}
        <ol className="space-y-1.5">
          {d.howToUse.map((s, i) => (
            <li key={i} className="flex gap-2 text-[12px] leading-snug">
              <span className="text-[#9a9a95] w-4 flex-shrink-0">{i + 1}.</span>
              <span><span className="font-semibold text-[#111110]">{s.who}:</span> <span className="text-[#4b4b47]">{s.what}</span></span>
            </li>
          ))}
        </ol>
      </Box>

      <Box title="Уровень">
        <div className="flex items-baseline gap-2">
          <span className="text-2xl font-bold text-[#111110]">{p.level}</span>
          <span className="text-[11px] text-[#9a9a95]">из {max}</span>
          <span className="text-sm font-semibold text-[#111110] ml-1">{p.title}</span>
        </div>
        <p className="text-[12px] text-[#4b4b47] mt-0.5">{p.meaning}</p>
        <div className="flex gap-1 mt-2">
          {p.levels.map(l => (
            <div key={l.n} title={`${l.n}. ${l.title}`}
              className={`h-1.5 flex-1 rounded-full ${l.n <= p.level ? 'bg-emerald-500' : l.n === p.level + 1 ? 'bg-amber-300' : 'bg-[#ececea]'}`} />
          ))}
        </div>

        {p.next && (
          <div className="mt-3">
            <p className="text-[12px] font-semibold text-[#111110]">До уровня {p.next.n} «{p.next.title}» — {p.next.pct}%</p>
            <ul className="mt-1 space-y-1">
              {p.next.goals.map((g, i) => (
                <li key={i} className="text-[12px] leading-snug">
                  <span>{g.done ? '✅' : '⬜'} {g.label}: <span className="font-medium">{g.now}</span></span>
                  {!g.done && <span className="block text-[11px] text-[#9a9a95] ml-5">как: {g.how}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}

        <details className="mt-3">
          <summary className="text-[11px] text-[#9a9a95] cursor-pointer">Все уровни</summary>
          <ul className="mt-1.5 space-y-1">
            {p.levels.map(l => (
              <li key={l.n} className="text-[11px] leading-snug">
                <span className={l.done ? 'text-emerald-700' : 'text-[#4b4b47]'}>{l.done ? '✅' : '⬜'} {l.n}. {l.title}</span>
                <span className="text-[#9a9a95]"> — {l.meaning}</span>
              </li>
            ))}
          </ul>
        </details>

        <p className="text-[10px] text-[#9a9a95] mt-2">
          Правил: {m.rules} · смет: {m.estimates} · черновиков КП: {m.kpDrafts} · с вопросами менеджеру: {m.questionsAsked} ·
          поправок ждут «да»: {m.lessonsOpen} · сверено с фактом: {m.factChecked}
        </p>
      </Box>

      <Box title="Навыки">
        <ul className="space-y-1">
          {d.skills.map(s => (
            <li key={s.name} className="text-[12px] leading-snug">
              {SKILL_ICON[s.state]} <span className="font-medium text-[#111110]">{s.name}</span>
              <span className="text-[#9a9a95]"> — {s.note}</span>
            </li>
          ))}
        </ul>
      </Box>
    </>
  )
}
