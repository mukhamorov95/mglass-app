'use client'

import { useCallback, useEffect, useState } from 'react'
import { mskToday, shiftDate, periodRange } from '@/lib/team-stats/period'
import { FAULT_CAUSES, causeLabel, type CauseCounts, type CauseKey, type FaultCause, type LossCrewRow, type LossReport as Report } from '@/lib/installations/faults'
import type { Trip } from '@/lib/installations/installers'

// «Где теряем»: доделки и рекламации по причинам и доля монтажей с первого раза по бригадам.
// Выезды без причины — внизу, причину ставят здесь же одним нажатием.

type Period = 'month' | 'prev_month' | '90d'
const PERIODS: { key: Period; label: string }[] = [
  { key: 'month', label: 'Этот месяц' },
  { key: 'prev_month', label: 'Прошлый месяц' },
  { key: '90d', label: '90 дней' },
]
const range = (p: Period, today: string) =>
  p === '90d' ? { from: shiftDate(today, -89), to: today } : periodRange(p, today)

const CAUSE_ORDER: CauseKey[] = ['install', 'production', 'measure', 'other', 'unknown']
const CAUSE_COLOR: Record<CauseKey, string> = {
  install: 'bg-red-500', production: 'bg-amber-500', measure: 'bg-blue-500', other: 'bg-[#9a9a95]', unknown: 'bg-[#e4e4e0]',
}
const pctTone = (p: number | null) => p == null ? 'text-[#9a9a95]' : p >= 85 ? 'text-emerald-700' : p < 70 ? 'text-red-700' : 'text-[#111110]'
const dm = (d: string | null) => d ? `${d.slice(8, 10)}.${d.slice(5, 7)}` : '—'

function CauseBar({ c, total }: { c: CauseCounts; total: number }) {
  if (!total) return <div className="h-2 rounded-full bg-[#f0f0ec]" />
  return (
    <div className="flex h-2 rounded-full overflow-hidden bg-[#f0f0ec]">
      {CAUSE_ORDER.map(k => c[k] ? <div key={k} className={CAUSE_COLOR[k]} style={{ width: `${c[k] / total * 100}%` }} title={`${causeLabel(k === 'unknown' ? null : k)}: ${c[k]}`} /> : null)}
    </div>
  )
}

function CauseLegend({ c }: { c: CauseCounts }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12px]">
      {CAUSE_ORDER.map(k => (
        <span key={k} className={k === 'unknown' && c[k] ? 'text-amber-800 font-semibold' : 'text-[#4b4b47]'}>
          <span className={`inline-block w-2 h-2 rounded-full mr-1 ${CAUSE_COLOR[k]}`} />
          {causeLabel(k === 'unknown' ? null : k)} {c[k]}
        </span>
      ))}
    </div>
  )
}

function CrewRow({ r }: { r: LossCrewRow }) {
  return (
    <div className="py-2.5 border-b border-[#f0f0ec] last:border-0">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[14px] font-semibold text-[#111110]">{r.name}</p>
        <p className={`text-[18px] font-bold ${pctTone(r.firstTimePct)}`}>{r.firstTimePct == null ? '—' : `${r.firstTimePct}%`}</p>
      </div>
      <p className="text-[12px] text-[#6b6b66] mb-1.5">
        С первого раза {r.firstTime} из {r.installs} · повторных выездов {r.followUps} (доделок {r.reworks}, рекламаций {r.claims})
      </p>
      <CauseBar c={r.byCause} total={r.followUps} />
      {r.followUps > 0 && <div className="mt-1.5"><CauseLegend c={r.byCause} /></div>}
    </div>
  )
}

function Unclassified({ t, onSaved }: { t: Trip; onSaved: () => void }) {
  const [cause, setCause] = useState<FaultCause | null>(null)
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(c: FaultCause) {
    if (c === 'other' && !note.trim()) { setCause('other'); setErr('Напишите, что случилось'); return }
    setBusy(true); setErr('')
    const res = await fetch(`/api/installer/trips/${t.id}/fault`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cause: c, note }) })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) { setErr(j.error ?? 'Не сохранилось'); return }
    onSaved()
  }
  const people = t.crew_members?.length ? t.crew_members.join(', ') : t.crew_name
  return (
    <div className="py-2.5 border-b border-[#f0f0ec] last:border-0">
      <p className="text-[13px] text-[#111110]">
        <span className="font-semibold">{dm(t.scheduled_date)} · #{t.order_no}</span>
        <span className={`ml-2 text-[10px] font-bold px-1.5 py-0.5 rounded ${t.kind === 'claim' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}>{t.kind === 'claim' ? 'Рекламация' : 'Доделка'}</span>
        {people && <span className="text-[#6b6b66]"> · {people}</span>}
      </p>
      {(t.title || t.result_note) && <p className="text-[12px] text-[#6b6b66]">{[t.title, t.result_note].filter(Boolean).join(' · ')}</p>}
      <div className="flex flex-wrap gap-1.5 mt-1.5 items-center">
        {FAULT_CAUSES.map(c => (
          <button key={c.key} disabled={busy} title={c.hint} onClick={() => c.key === 'other' && cause !== 'other' ? setCause('other') : save(c.key)}
            className={`text-[12px] px-2.5 py-1 rounded-lg border ${cause === c.key ? 'bg-[#111110] text-white border-[#111110]' : 'border-[#e4e4e0] text-[#111110] hover:border-[#111110]'} disabled:opacity-50`}>{c.label}</button>
        ))}
        {cause === 'other' && (
          <input autoFocus value={note} onChange={e => setNote(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') save('other') }}
            placeholder="Что случилось — Enter" className="flex-1 min-w-[180px] border border-[#e4e4e0] rounded-lg px-2.5 py-1 text-[12px] outline-none focus:border-[#111110]" />
        )}
      </div>
      {err && <p className="text-[12px] text-red-700 mt-1">{err}</p>}
    </div>
  )
}

export default function LossReport() {
  const [period, setPeriod] = useState<Period>('month')
  const [view, setView] = useState<'crews' | 'people'>('crews')
  const [data, setData] = useState<Report | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async (p: Period) => {
    const r = range(p, mskToday())
    try {
      const res = await fetch(`/api/installer/losses?from=${r.from}&to=${r.to}`)
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error ?? 'Не загрузилось')
      setData(j); setError('')
    } catch (e) { setError((e as Error).message) }
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- загрузка с сервера при смене периода
  useEffect(() => { void load(period) }, [load, period])

  const rows = (view === 'crews' ? data?.crews : data?.people) ?? []
  const t = data?.total
  return (
    <div className="bg-white rounded-xl border border-[#e4e4e0] p-4 space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="text-[15px] font-semibold text-[#111110]">Где теряем: доделки и рекламации</h2>
        <div className="flex gap-1">
          {PERIODS.map(p => (
            <button key={p.key} onClick={() => setPeriod(p.key)}
              className={`text-[12px] px-2.5 py-1 rounded-full ${period === p.key ? 'bg-[#111110] text-white' : 'bg-[#f0f0ec] text-[#6b6b66] hover:text-[#111110]'}`}>{p.label}</button>
          ))}
        </div>
      </div>
      {error && <p className="text-[13px] text-red-700">{error}</p>}
      {!data && !error && <p className="text-[13px] text-[#9a9a95]">Загружаю…</p>}
      {data && t && (
        <>
          <div>
            <p className="text-[13px] text-[#111110] mb-1.5">
              Повторных выездов за период: <b>{t.followUps}</b> — доделок {t.reworks}, рекламаций {t.claims}
            </p>
            <CauseBar c={t.byCause} total={t.followUps} />
            <div className="mt-1.5"><CauseLegend c={t.byCause} /></div>
            {t.byCause.unknown > 0 && (
              <p className="text-[12px] text-amber-800 mt-2">
                У {t.byCause.unknown} из {t.followUps} причина не указана — разберите их внизу, иначе непонятно, где теряем.
              </p>
            )}
          </div>

          <div>
            <div className="flex items-center gap-1.5 mb-1">
              <p className="text-[12px] font-semibold uppercase tracking-widest text-[#9a9a95] mr-auto">С первого раза</p>
              {([['crews', 'Бригады'], ['people', 'Люди']] as const).map(([v, l]) => (
                <button key={v} onClick={() => setView(v)}
                  className={`text-[12px] px-2.5 py-1 rounded-lg ${view === v ? 'bg-[#f0f0ec] text-[#111110] font-semibold' : 'text-[#6b6b66]'}`}>{l}</button>
              ))}
            </div>
            {rows.length ? rows.map(r => <CrewRow key={r.key} r={r} />) : <p className="text-[13px] text-[#9a9a95]">Закрытых монтажей за период нет.</p>}
            <p className="text-[11px] text-[#9a9a95] mt-2">
              Монтаж «с первого раза» — после него по заказу не было доделки или рекламации (смотрим 60 дней вперёд).
              Повторный выезд считается против бригады, которая монтировала, кто бы ни ездил доделывать. Сверху — у кого хуже.
            </p>
          </div>

          {data.unclassified.length > 0 && (
            <div>
              <p className="text-[12px] font-semibold uppercase tracking-widest text-amber-800 mb-1">Без причины · {data.unclassified.length}</p>
              {data.unclassified.map(x => <Unclassified key={x.id} t={x} onSaved={() => load(period)} />)}
            </div>
          )}
        </>
      )}
    </div>
  )
}
