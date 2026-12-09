'use client'

import { useActionState } from 'react'
import { decideDraft, type DecideState } from './actions'

export function DecideForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState<DecideState, FormData>(decideDraft, null)
  return (
    <form action={action} className="mt-3 flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input name="note" placeholder="Комментарий (необязательно)" className="min-w-[200px] flex-1 rounded-lg border border-[#e4e4e0] px-3 py-2 text-sm" />
      <button name="decision" value="approve" disabled={pending} className="rounded-lg bg-[#111110] px-3 py-2 text-sm text-white disabled:opacity-50">Одобрить к публикации</button>
      <button name="decision" value="reject" disabled={pending} className="rounded-lg border border-[#e4e4e0] px-3 py-2 text-sm disabled:opacity-50">Отклонить</button>
      {state && <p className={`w-full text-sm ${state.ok ? 'text-emerald-700' : 'text-red-700'}`}>{state.message}</p>}
    </form>
  )
}
