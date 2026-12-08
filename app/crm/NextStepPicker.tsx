'use client'

import { useMemo, useState } from 'react'
import { quickDue, TASK_KINDS, type TaskKind } from '@/lib/crm/dealTasks'

export type NextStepValue = { kind: TaskKind; title: string; due_at: string }

// Выбор следующего шага: что сделать и когда — в два нажатия. Общий для новой сделки
// и для «Выполнено → что дальше» в карточке.
export function NextStepPicker({ value, onChange }: { value: NextStepValue; onChange: (v: NextStepValue) => void }) {
  const quick = useMemo(() => quickDue(), [])
  const [custom, setCustom] = useState(false)
  const localValue = new Date(Date.parse(value.due_at) + 3 * 3600_000).toISOString().slice(0, 16)
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap gap-1">
        {TASK_KINDS.map(k => (
          <button key={k.key} type="button" onClick={() => onChange({ ...value, kind: k.key, title: k.label })}
            className={`rounded border px-2 text-[12px] leading-6 ${value.kind === k.key ? 'border-[var(--mg-label)] bg-[var(--mg-tint)] text-[var(--mg-onTint)]' : 'border-[var(--mg-separator)] hover:border-[var(--mg-label3)]'}`}>{k.label}</button>
        ))}
      </div>
      <input value={value.title} onChange={e => onChange({ ...value, title: e.target.value })} placeholder="Что сделать"
        className="h-8 w-full rounded-[8px] border border-[var(--mg-separator)] px-2.5 text-[13px] outline-none focus:border-[var(--mg-label3)]" />
      <div className="flex flex-wrap items-center gap-1">
        {quick.map(q => (
          <button key={q.label} type="button" onClick={() => { setCustom(false); onChange({ ...value, due_at: q.at }) }}
            className={`rounded border px-2 text-[12px] leading-6 ${!custom && value.due_at === q.at ? 'border-[var(--mg-label)] bg-[var(--mg-tint)] text-[var(--mg-onTint)]' : 'border-[var(--mg-separator)] hover:border-[var(--mg-label3)]'}`}>{q.label}</button>
        ))}
        <input type="datetime-local" value={localValue}
          onChange={e => { setCustom(true); if (e.target.value) onChange({ ...value, due_at: new Date(`${e.target.value}:00+03:00`).toISOString() }) }}
          className="h-7 rounded border border-[var(--mg-separator)] px-1.5 text-[12px]" title="Своя дата и время (Москва)" />
      </div>
    </div>
  )
}

export function defaultNextStep(): NextStepValue {
  return { kind: 'call', title: 'Позвонить', due_at: quickDue()[0].at }
}
