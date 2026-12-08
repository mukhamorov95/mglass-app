'use client'

// Рейтинг сотрудников: переключатель периода и сетка карточек, первое место крупнее.
// Данные приходят снаружи — компонент общий для замерщиков и монтажных бригад.

import StaffStatCard, { type StaffStat } from '@/components/team-stats/StaffStatCard'
import { STAT_PERIODS, type StatPeriod } from '@/lib/team-stats/period'

export default function StaffLeaderboard(p: {
  title: string
  note?: string | null
  period: StatPeriod
  onPeriod: (p: StatPeriod) => void
  items: StaffStat[]
  loading?: boolean
  error?: string
  empty?: string
}) {
  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2 flex-wrap">
        <p className="text-[12px] font-semibold text-[#4b4b47]">{p.title}</p>
        <div className="ml-auto flex gap-1 overflow-x-auto">
          {STAT_PERIODS.map(x => (
            <button key={x.key} onClick={() => p.onPeriod(x.key)}
              className={`text-[12px] px-2.5 py-1 rounded-full whitespace-nowrap ${p.period === x.key ? 'bg-[#111110] text-white' : 'bg-[#f0f0ec] text-[#6b6b66] hover:text-[#111110]'}`}>
              {x.label}
            </button>
          ))}
        </div>
      </div>
      {p.error ? <p className="text-[12px] text-red-600">{p.error}</p>
        : p.loading && p.items.length === 0 ? <p className="text-[12px] text-[#9a9a95]">Считаю…</p>
        : p.items.length === 0 ? <p className="text-[12px] text-[#c4c4be]">{p.empty ?? 'Нет данных за период.'}</p>
        : (
          <div className={`grid gap-2 sm:grid-cols-2 lg:grid-cols-3 ${p.loading ? 'opacity-60' : ''}`}>
            {p.items.map((s, i) => <StaffStatCard key={s.id} s={s} highlight={i === 0 && p.items.length > 1} />)}
          </div>
        )}
      {p.note && <p className="text-[11px] text-[#9a9a95]">{p.note}</p>}
    </section>
  )
}
