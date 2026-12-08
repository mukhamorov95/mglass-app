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
          ? `h-6 rounded-md border px-2 text-[12px] disabled:opacity-50 ${dark === 'pri' ? 'border-[#f3f3f0] bg-[#f3f3f0] text-[#111110]' : 'border-[#3a3a37] bg-[#2a2a28] text-[#f3f3f0]'}`
          : primary
          ? 'h-6 rounded-md border border-[#111110] bg-[#111110] px-2 text-[12px] text-white hover:bg-[#2b2b29] disabled:opacity-50'
          : `rounded-lg border border-[#e4e4e0] px-2.5 py-1 text-[13px] hover:border-[#9a9a95] disabled:opacity-50 ${compact ? 'text-[#6b6b66]' : 'font-medium text-[#111110]'}`}>
        {state.kind === 'busy' ? 'Соединяю…' : 'Позвонить'}
      </button>
      {!noMobile && <a href={`tel:${phone}`} title="Набрать с этого телефона, без АТС" className="text-[12px] text-[#9a9a95] hover:text-[#111110]">с телефона</a>}
      {state.text && <span className={`text-[12px] ${state.kind === 'err' ? (dark ? 'text-[#f4a39b]' : 'text-[#a3322a]') : dark ? 'text-[#9fd3ae]' : 'text-[#2f8a4c]'}`}>{state.text}</span>}
    </span>
  )
}
