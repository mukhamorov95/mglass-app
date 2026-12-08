'use client'

// Автоматизации без модели (кроны из cron_runs): синхронизации, сверки, бэкапы. Только чтение.
// Перенесено из «Командного центра ИИ» (08.12): там они были рядом с агентами — здесь тоже.
// Кроны, за которыми стоит агент из реестра (утренний брифинг, рекомендации), показаны в карточке агента.

import { useEffect, useState } from 'react'
import { loadJson } from '@/lib/toast'
import { JOB, ago, cronState, type Cron } from '@/lib/ai/agentsCatalog'
import { AGENTS } from '@/lib/agents/registry'

const AGENT_JOBS = new Set(AGENTS.map(a => a.cronJob).filter(Boolean) as string[])
const DOT = { ok: 'bg-emerald-500', stale: 'bg-amber-400', error: 'bg-red-500' } as const

export default function Automations() {
  const [crons, setCrons] = useState<Cron[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [now, setNow] = useState(0)

  useEffect(() => {
    loadJson<{ crons: Cron[] }>('/api/admin/agents/crons', { cache: 'no-store' })
      .then(r => { setNow(Date.now()); if (r.error !== null) setErr(r.error); else setCrons(r.data.crons) })
  }, [])

  const rows = (crons ?? []).filter(c => !AGENT_JOBS.has(c.job)).map(c => ({ ...c, st: cronState(c, now) }))
    .sort((a, b) => ({ error: 0, stale: 1, ok: 2 }[a.st] - { error: 0, stale: 1, ok: 2 }[b.st]) || (JOB[a.job] ?? a.job).localeCompare(JOB[b.job] ?? b.job))
  const bad = rows.filter(r => r.st !== 'ok').length

  return (
    <section className="mb-6">
      <p className="text-[11px] font-semibold text-[#a8a8a3] uppercase tracking-wide mb-2">
        Автоматизации без ИИ {crons && <span className="normal-case font-normal">· в норме {rows.length - bad} из {rows.length}</span>}
      </p>
      <div className="bg-white rounded-xl border border-[#e8e8e5] px-4 py-3">
        {err && <p className="text-[12px] text-red-600">Не загрузились: {err}</p>}
        {!crons && !err && <p className="text-[12px] text-[#9a9a95]">Загрузка…</p>}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4">
          {rows.map(c => (
            <div key={c.job} className="py-1.5 text-[12px]" title={c.st === 'error' && c.last_error ? c.last_error.replace(/<[^>]+>/g, ' ').slice(0, 200) : undefined}>
              <div className="flex items-center gap-2">
                <span className={`h-2 w-2 rounded-full shrink-0 ${DOT[c.st]}`} />
                <span className="truncate text-[#111110]">{JOB[c.job] ?? c.job}</span>
                <span className="ml-auto shrink-0 text-[11px] text-[#9a9a95]">
                  {c.st === 'error' ? `ошибка ${ago(c.last_error_at, now)}` : c.st === 'stale' ? `не запускалась ${ago(c.last_started_at, now)}` : ago(c.last_ok_at, now)}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
