'use client'

// «Моя неделя»: семь дней полоской, на каждом — число выездов. Выходной — серым.
// Общая для замерщиков и монтажных бригад; что считать выездом — решает вызывающий.

const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']

export type WeekDay = { date: string; count: number; off?: boolean; alert?: boolean }

export default function WeekStrip({ days, selected, onSelect, today }: {
  days: WeekDay[]
  selected?: string | null
  onSelect?: (date: string) => void
  today: string
}) {
  return (
    <div className="grid grid-cols-7 gap-1">
      {days.map(d => {
        const dt = new Date(`${d.date}T00:00:00Z`)
        const isSel = selected === d.date
        const isToday = d.date === today
        return (
          <button key={d.date} type="button" onClick={() => onSelect?.(d.date)}
            className={`rounded-xl border px-1 py-1.5 text-center transition-colors ${isSel ? 'bg-[#111110] border-[#111110] text-white'
              : d.off ? 'bg-[#f5f5f3] border-[#ecece8] text-[#c4c4be]'
              : d.alert ? 'bg-red-50 border-red-200 text-red-700'
              : 'bg-white border-[#e4e4e0] text-[#111110] hover:bg-[#fafaf8]'}`}>
            <p className={`text-[10px] uppercase ${isSel ? 'text-white/70' : 'text-[#9a9a95]'}`}>{isToday ? 'сег' : WD[dt.getUTCDay()]}</p>
            <p className="text-[12px] font-semibold leading-tight">{dt.getUTCDate()}</p>
            <p className={`text-[15px] font-bold leading-tight ${d.count === 0 && !isSel ? 'opacity-30' : ''}`}>{d.off && d.count === 0 ? '—' : d.count}</p>
          </button>
        )
      })}
    </div>
  )
}
