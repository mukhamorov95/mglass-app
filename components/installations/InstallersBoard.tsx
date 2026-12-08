'use client'

import { useEffect, useState } from 'react'
import StaffLeaderboard from '@/components/team-stats/StaffLeaderboard'
import type { StaffStat } from '@/components/team-stats/StaffStatCard'
import { mskToday, periodRange, type StatPeriod } from '@/lib/team-stats/period'
import type { BoardRow, KindFilter } from '@/lib/installations/installers'

// Рейтинг монтажных бригад и людей для руководства (docs/installations/INSTALLER_CABINET.md, К3).
// Место — по закрытым выездам, при равенстве меньше висящих, затем «с первого раза».
// Денег нет: смысл «суммы монтажа» не решён.

const KINDS: { key: KindFilter; label: string }[] = [
  { key: 'all', label: 'Все выезды' },
  { key: 'install', label: 'Монтажи' },
  { key: 'rework', label: 'Доделки' },
  { key: 'claim', label: 'Рекламации' },
]

function toStat(r: BoardRow): StaffStat {
  const s = r.stats
  return {
    id: r.key, rank: r.rank, name: r.name, subtitle: r.subtitle, photoUrl: r.photo_url,
    headline: { label: 'Закрыто выездов', value: String(s.done) },
    kpis: [
      { label: 'Выездов', value: String(s.trips) },
      { label: 'Висит', value: String(s.hanging), tone: s.hanging ? 'bad' : 'neutral', hint: 'День выезда прошёл, а отметки «сделано» нет, или отмечено «не закончено»' },
      { label: 'С первого раза', value: s.firstTimePct == null ? '—' : `${s.firstTimePct}%`, tone: s.firstTimePct != null && s.firstTimePct >= 85 ? 'good' : s.firstTimePct != null && s.firstTimePct < 70 ? 'bad' : 'neutral', hint: 'Монтажи, после которых по заказу не было доделки или рекламации' },
      { label: 'Рекламаций', value: String(s.claims), tone: s.claims ? 'bad' : 'neutral' },
      { label: 'Доделок', value: String(s.reworks), tone: s.reworks ? 'bad' : 'neutral' },
      { label: 'Впереди', value: String(s.upcoming) },
    ],
  }
}

export default function InstallersBoard() {
  const [period, setPeriod] = useState<StatPeriod>('month')
  const [kind, setKind] = useState<KindFilter>('all')
  const [view, setView] = useState<'crews' | 'people'>('crews')
  const [data, setData] = useState<{ crews: BoardRow[]; people: BoardRow[] } | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let off = false
    const r = periodRange(period, mskToday())
    fetch(`/api/installer/board?from=${r.from}&to=${r.to}&kind=${kind}`)
      .then(async res => { const j = await res.json().catch(() => ({})); if (!res.ok) throw new Error(j.error ?? 'Не загрузилось'); return j })
      .then(j => { if (!off) { setData(j); setError('') } })
      .catch(e => { if (!off) setError((e as Error).message) })
      .finally(() => { if (!off) setLoading(false) })
    return () => { off = true }
  }, [period, kind])

  const items = (view === 'crews' ? data?.crews : data?.people)?.map(toStat) ?? []
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {([['crews', 'Бригады'], ['people', 'Люди']] as const).map(([v, l]) => (
          <button key={v} onClick={() => setView(v)}
            className={`text-[13px] px-3 py-1.5 rounded-lg ${view === v ? 'bg-[#111110] text-white font-semibold' : 'bg-white border border-[#e4e4e0] text-[#4b4b47]'}`}>{l}</button>
        ))}
        <span className="w-px bg-[#e4e4e0] mx-1" />
        {KINDS.map(k => (
          <button key={k.key} onClick={() => { setLoading(true); setKind(k.key) }}
            className={`text-[12px] px-2.5 py-1.5 rounded-lg ${kind === k.key ? 'bg-[#f0f0ec] text-[#111110] font-semibold' : 'text-[#6b6b66]'}`}>{k.label}</button>
        ))}
      </div>
      <StaffLeaderboard
        title={view === 'crews' ? 'Рейтинг бригад' : 'Рейтинг монтажников'}
        period={period} onPeriod={p => { setLoading(true); setPeriod(p) }}
        items={items} loading={loading} error={error}
        empty="За период выездов нет."
        note="Место — по закрытым выездам; при равенстве выше тот, у кого меньше висящих. Бригада считает совместный выезд один раз. Выезды из календаря до 08.12 закрыты по дате — отметки людей начнутся с кабинета."
      />
    </div>
  )
}
