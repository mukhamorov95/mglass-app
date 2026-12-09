'use client'

// Панель фильтров списков бухгалтерии (пожелание Алёны 09.12.2026). Одна на все вкладки:
// контрагент/номер, сумма от-до, статус документа, дата документа. Статусы и наличие даты
// задаёт экран — там, где период уже выбран сверху (месяц, с-по), даты здесь не дублируются.

import { EMPTY_FILTERS, filtersActive, type Filters } from '@/lib/accounting/listFilter'

export type StatusOption = { value: string; label: string }

const inp = 'h-8 px-2 rounded-lg border border-[#e4e4e0] bg-white text-[13px] text-[#111110] outline-none focus:border-[#111110]'
const lbl = 'text-[11px] text-[#9a9a95] flex flex-col gap-0.5'

export function ListFilters({
  value, onChange, statuses, dates = true, amounts = true, placeholder = 'Контрагент, №, назначение',
  shown, total, unknown, unknownLabel = 'без суммы или даты',
}: {
  value: Filters
  onChange: (f: Filters) => void
  statuses?: StatusOption[]
  dates?: boolean
  /** false — в списке нет сумм (голосовые предложения): поля «от-до» не рисуем. */
  amounts?: boolean
  placeholder?: string
  // Сколько показано из сколько: иначе отфильтрованный список читается как «всё, что есть».
  shown?: number
  total?: number
  unknown?: number
  unknownLabel?: string
}) {
  const set = (patch: Partial<Filters>) => onChange({ ...value, ...patch })
  const active = filtersActive(value)
  return (
    <div className="bg-white rounded-xl border border-[#e4e4e0] p-2.5">
      <div className="flex flex-wrap items-end gap-2">
        <label className={`${lbl} flex-1 min-w-[160px]`}>
          Поиск
          <input value={value.q} onChange={e => set({ q: e.target.value })} placeholder={placeholder}
            className={`${inp} w-full`} />
        </label>
        {amounts && (
          <>
            <label className={lbl}>
              Сумма от
              <input value={value.min} onChange={e => set({ min: e.target.value })} inputMode="decimal" placeholder="—"
                className={`${inp} w-[92px] font-mono`} />
            </label>
            <label className={lbl}>
              до
              <input value={value.max} onChange={e => set({ max: e.target.value })} inputMode="decimal" placeholder="—"
                className={`${inp} w-[92px] font-mono`} />
            </label>
          </>
        )}
        {statuses && statuses.length > 0 && (
          <label className={lbl}>
            Статус
            <select value={value.status} onChange={e => set({ status: e.target.value })} className={inp}>
              <option value="">любой</option>
              {statuses.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
        )}
        {dates && (
          <>
            <label className={lbl}>
              Дата с
              <input type="date" value={value.from} onChange={e => set({ from: e.target.value })} className={inp} />
            </label>
            <label className={lbl}>
              по
              <input type="date" value={value.to} onChange={e => set({ to: e.target.value })} className={inp} />
            </label>
          </>
        )}
        {active && (
          <button onClick={() => onChange(EMPTY_FILTERS)}
            className="h-8 px-3 rounded-lg border border-[#e4e4e0] text-[12px] text-[#6b6b66] hover:text-[#111110] hover:border-[#111110]">
            Сбросить
          </button>
        )}
      </div>
      {active && (shown != null || unknown) ? (
        <p className="text-[12px] text-[#6b6b66] mt-1.5">
          {shown != null && total != null ? `Показано ${shown} из ${total}` : shown != null ? `Показано ${shown}` : ''}
          {unknown ? <span className="text-amber-700">{shown != null ? ' · ' : ''}скрыто {unknown} — {unknownLabel}, фильтр о них не знает</span> : null}
        </p>
      ) : null}
    </div>
  )
}
