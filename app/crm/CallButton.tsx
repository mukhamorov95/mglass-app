'use client'

import { useState } from 'react'

// «Позвонить» через АТС: она звонит на внутренний номер нажавшего, он берёт трубку —
// АТС набирает клиента. Звонок и запись остаются в АТС и приходят в ленту клиента.
// Рядом — обычный набор с телефона, если АТС недоступна или менеджер на выезде.
// Без dealId звонок идёт по номеру клиента из «Входящих» (АТС-маршрут принимает phone).
export default function CallButton({ dealId, phone, compact, primary, noMobile, dark }: { dealId?: number; phone: string; compact?: boolean; primary?: boolean; noMobile?: boolean; dark?: 'pri' | 'plain' }) {
  const [state, setState] = useState<{ kind: 'idle' | 'busy' | 'ok' | 'err'; text?: string }>({ kind: 'idle' })
  if (!phone) return null

  const call = async () => {
    setState({ kind: 'busy' })
    try {
      const r = await fetch('/api/call', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dealId ? { deal_id: dealId } : { phone }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error ?? `ошибка ${r.status}`)
      if (!j.ok) throw new Error(String(j.result?.comment ?? 'АТС не приняла звонок'))
      setState({ kind: 'ok', text: j.ownExt ? `АТС звонит вам на ${j.ext} — возьмите трубку` : `АТС звонит на общий номер ${j.ext}: свой внутренний номер задайте в «Пользователях»` })
    } catch (e) {
      setState({ kind: 'err', text: `Не позвонили: ${(e as Error).message}` })
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <button onClick={call} disabled={state.kind === 'busy'}
        className={dark
          ? `h-6 rounded-[8px] border px-2 text-[12px] disabled:opacity-50 ${dark === 'pri' ? 'border-[var(--mg-fill2)] bg-[var(--mg-fill2)] text-[var(--mg-label)]' : 'border-[var(--mg-label2)] bg-[var(--mg-tint)] text-[var(--mg-onTint)]'}`
          : primary
          ? 'h-6 rounded-[8px] border border-[var(--mg-tint)] bg-[var(--mg-tint)] px-2 text-[12px] text-[var(--mg-onTint)] hover:bg-[var(--mg-tint)] disabled:opacity-50'
          : `rounded-lg border border-[var(--mg-separator)] px-2.5 py-1 text-[13px] hover:border-[var(--mg-label3)] disabled:opacity-50 ${compact ? 'text-[var(--mg-label2)]' : 'font-medium text-[var(--mg-label)]'}`}>
        {state.kind === 'busy' ? 'Соединяю…' : 'Позвонить'}
      </button>
      {!noMobile && <a href={`tel:${phone}`} title="Набрать с этого телефона, без АТС" className="text-[12px] text-[var(--mg-label3)] hover:text-[var(--mg-label)]">с телефона</a>}
      {state.text && <span className={`text-[12px] ${state.kind === 'err' ? (dark ? 'text-[#f4a39b]' : 'text-[#a3322a]') : dark ? 'text-[#9fd3ae]' : 'text-[#2f8a4c]'}`}>{state.text}</span>}
    </span>
  )
}
