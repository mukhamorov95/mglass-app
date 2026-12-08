'use client'

import { useActionState } from 'react'
import { takeSnapshot, type SnapshotState } from './actions'

export function SnapshotForm({ site, suggested }: { site: string; suggested: string }) {
  const [state, action, pending] = useActionState<SnapshotState, FormData>(takeSnapshot, null)
  return (
    <form action={action} className="flex flex-wrap items-end gap-2 text-sm">
      <input type="hidden" name="site" value={site} />
      <label className="grid gap-1">
        <span className="text-xs text-[#9a9a95]">Название точки</span>
        <input name="label" defaultValue={suggested} className="w-72 rounded-lg border border-[#e4e4e0] bg-white px-3 py-2" />
      </label>
      <label className="grid gap-1">
        <span className="text-xs text-[#9a9a95]">Окно, дней до вчера</span>
        <select name="days" defaultValue="30" className="rounded-lg border border-[#e4e4e0] bg-white px-3 py-2">
          <option value="7">7</option>
          <option value="30">30</option>
          <option value="90">90</option>
        </select>
      </label>
      <button disabled={pending} className="cursor-pointer rounded-lg bg-[#111110] px-4 py-2 text-white disabled:opacity-50">
        {pending ? 'Сохраняю…' : 'Зафиксировать точку'}
      </button>
      {state && <span role="status" className={state.ok ? 'text-emerald-700' : 'text-red-700'}>{state.message}</span>}
    </form>
  )
}
