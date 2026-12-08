// Карточка сотрудника в рейтинге — общая для замерщиков и монтажных бригад.
// Место, имя, главная цифра периода и сетка KPI. Зелёным — сильная сторона,
// красным — то, что ждёт действия. Без привязки к предметной области.

export type StatTone = 'good' | 'bad' | 'neutral'
export type StaffKpi = { label: string; value: string; hint?: string; tone?: StatTone }
export type StaffStat = {
  id: string
  rank?: number | null
  name: string
  subtitle?: string | null
  photoUrl?: string | null
  headline: { label: string; value: string }
  kpis: StaffKpi[]
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('') || '?'

const TONE: Record<StatTone, string> = {
  good: 'bg-emerald-50 border-emerald-200 text-emerald-800',
  bad: 'bg-red-50 border-red-200 text-red-700',
  neutral: 'bg-[#fafaf8] border-[#ecece8] text-[#111110]',
}

export default function StaffStatCard({ s, highlight = false }: { s: StaffStat; highlight?: boolean }) {
  return (
    <article className={`bg-white border rounded-2xl p-3 sm:p-4 flex flex-col gap-3 ${highlight ? 'border-[#111110] shadow-sm' : 'border-[#e4e4e0]'}`}>
      <header className="flex items-center gap-3">
        {s.photoUrl
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={s.photoUrl} alt="" className="w-12 h-12 rounded-xl object-cover shrink-0" />
          : <div className="w-12 h-12 rounded-xl bg-[#111110] text-white flex items-center justify-center text-[16px] font-bold shrink-0">{initials(s.name)}</div>}
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-bold text-[#111110] truncate">{s.name}</p>
          {s.subtitle && <p className="text-[11px] text-[#9a9a95] truncate">{s.subtitle}</p>}
        </div>
        {s.rank != null && <span className="text-[13px] font-bold text-[#9a9a95] shrink-0">№ {s.rank}</span>}
      </header>
      <div className="flex items-center justify-between rounded-lg bg-[#111110] text-white px-3 py-1.5">
        <span className="text-[12px] font-semibold">{s.headline.label}</span>
        <span className="text-[15px] font-bold">{s.headline.value}</span>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {s.kpis.map(k => (
          <div key={k.label} title={k.hint} className={`rounded-lg border px-2 py-1.5 text-center ${TONE[k.tone ?? 'neutral']}`}>
            <p className="text-[9px] uppercase tracking-wide leading-tight opacity-70">{k.label}</p>
            <p className="text-[14px] font-bold leading-tight mt-0.5">{k.value}</p>
          </div>
        ))}
      </div>
    </article>
  )
}
