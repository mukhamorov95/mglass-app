'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { sendOrToast, toast } from '@/lib/toast'
import type { MissingItem, ClientItem } from '@/lib/deals/smetaHandoff'

// Блок «Сметчик» в документах сделки: передать сделку сметчику и увидеть результат.
// Цена считается на сервере формулой сметчика от ИП; себестоимость приходит внутренним
// ролям (seeCost: руководство, сметчик, менеджер, закупщик). Клиенту — только КП.

type Est = {
  id: number; status: 'requested' | 'estimated' | 'kp_draft' | 'cancelled'
  request_note: string | null; requested_by_name: string | null; missing: MissingItem[]
  items: ClientItem[] | null; cost?: number | null; price_target: number | null; price_min: number | null
  margin_target: number | null; margin_min: number | null; estimate_note: string | null
  estimated_by: string | null; estimated_at: string | null; kp_id: number | null; created_at: string
}

const fmt = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`
const when = (s: string) => new Date(s).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

export default function DealSmeta({ dealId, onKp }: { dealId: number; onKp: () => void }) {
  const [list, setList] = useState<Est[] | null>(null)
  const [seeCost, setSeeCost] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/deals/${dealId}/smeta`)
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setErr(j.error ?? `ошибка ${r.status}`); return }
      setErr(null); setList(j.estimates ?? []); setSeeCost(!!j.seeCost)
    } catch { setErr('сеть недоступна') }
  }, [dealId])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- загрузка при открытии карточки
  useEffect(() => { load() }, [load])

  async function request() {
    setBusy(true)
    try {
      const r = await sendOrToast('Сделка не передана сметчику', `/api/deals/${dealId}/smeta`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note }),
      }, 'Нажмите «Передать» ещё раз')
      if (r) {
        const j = await r.json().catch(() => ({})) as { missing?: MissingItem[] }
        const blocking = (j.missing ?? []).filter(m => m.blocking)
        if (blocking.length) toast.error('Передано, но сметчику не хватает данных', { detail: blocking.map(m => m.label).join('; ') })
        else toast.success('Передано сметчику', { detail: 'Смета и черновик КП появятся здесь.' })
        setOpen(false); setNote(''); await load(); onKp()
      }
    } finally { setBusy(false) }
  }

  const last = list?.[0] ?? null
  const STATUS: Record<Est['status'], string> = {
    requested: 'ждёт сметы', estimated: 'смета готова', kp_draft: 'черновик КП готов', cancelled: 'отменено',
  }

  return (
    <div className="bg-white border border-[#e4e4e0] rounded-lg overflow-hidden">
      <div className="px-5 py-3 border-b border-[#f0f0ec] flex items-center justify-between gap-3">
        <p className="text-[12px] font-semibold text-[#9a9a95] uppercase tracking-wider">
          Сметчик{last ? <span className="normal-case tracking-normal font-normal ml-2 text-[#6b6b66]">· {STATUS[last.status]}</span> : null}
        </p>
        <button onClick={() => setOpen(v => !v)}
          className="text-[12px] font-semibold px-3 py-1.5 rounded-lg border border-[#111110] text-[#111110] hover:bg-[#111110] hover:text-white transition-colors">
          {open ? 'Отмена' : last?.status === 'requested' ? 'Обновить заявку' : 'Передать сметчику'}
        </button>
      </div>

      {open && (
        <div className="px-5 py-3 bg-[#fafaf9] border-b border-[#f0f0ec] space-y-2">
          <p className="text-[12px] text-[#6b6b66]">Сметчик получит всё из сделки: клиента, адрес, замер, чертёж, расчёты и договорённости. Цена считается от ИП при марже 40%, минимум 30%.</p>
          <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} placeholder="Что важно: стекло, фурнитура, сроки, пожелания клиента"
            className="w-full bg-white border border-[#e4e4e0] rounded-lg px-3 py-2 text-[13px] outline-none focus:border-[#111110] resize-y" />
          <button onClick={request} disabled={busy}
            className="text-[13px] font-semibold px-4 py-2 rounded-lg bg-[#111110] text-white hover:bg-[#2a2a28] disabled:opacity-40">
            {busy ? 'Передаю…' : 'Передать'}
          </button>
        </div>
      )}

      {err ? <p className="px-5 py-4 text-[13px] text-[#c23a2b]">Не удалось загрузить сметы: {err}</p>
      : list === null ? <p className="px-5 py-4 text-[13px] text-[#9a9a95]">Загрузка…</p>
      : !last ? <p className="px-5 py-4 text-[13px] text-[#9a9a95]">Смету ещё не заказывали. «Передать сметчику» — и он посчитает себестоимость и цену, а КП соберётся черновиком.</p>
      : (
        <div className="px-5 py-3 space-y-2">
          <p className="text-[11px] text-[#9a9a95]">
            Заявка {when(last.created_at)}{last.requested_by_name ? ` · ${last.requested_by_name}` : ''}
            {last.estimated_at ? ` · смета ${when(last.estimated_at)}${last.estimated_by ? ` · ${last.estimated_by}` : ''}` : ''}
          </p>
          {last.request_note && <p className="text-[12.5px] text-[#4b4b47]">«{last.request_note}»</p>}

          {last.status === 'requested' && last.missing.length > 0 && (
            <ul className="text-[12.5px] space-y-0.5">
              {last.missing.map(m => (
                <li key={m.key} className={m.blocking ? 'text-[#b42318]' : 'text-[#a15c07]'}>{m.blocking ? '✕' : '!'} {m.label}</li>
              ))}
            </ul>
          )}

          {last.price_target != null && (
            <div className="rounded-lg bg-[#f5f5f3] px-3 py-2 text-[13px] space-y-1">
              <p className="flex justify-between gap-3"><span>Цена клиенту (маржа {last.margin_target ?? 40}%)</span><b className="tabular-nums">{fmt(Number(last.price_target))}</b></p>
              {last.price_min != null && <p className="flex justify-between gap-3 text-[#6b6b66]"><span>Минимум (маржа {last.margin_min ?? 30}%) — ниже только с согласия владельца</span><span className="tabular-nums">{fmt(Number(last.price_min))}</span></p>}
              {seeCost && last.cost != null && <p className="flex justify-between gap-3 text-[#6b6b66]"><span>Себестоимость с браком</span><span className="tabular-nums">{fmt(Number(last.cost))}</span></p>}
            </div>
          )}
          {last.items && last.items.length > 0 && (
            <div className="divide-y divide-[#f0f0ec] text-[12.5px]">
              {last.items.map(i => (
                <p key={i.name} className="py-1 flex justify-between gap-3"><span>{i.name}{i.qty > 1 ? ` × ${i.qty}` : ''}</span><span className="tabular-nums">{fmt(i.sum)}</span></p>
              ))}
            </div>
          )}
          {last.estimate_note && <p className="text-[12px] text-[#6b6b66]">Сметчик: {last.estimate_note}</p>}
          {last.kp_id && (
            <p className="text-[12.5px]"><Link href={`/kp?edit=${last.kp_id}`} className="text-[#1f5fbf] hover:underline">Открыть черновик КП</Link> — проверьте и отправьте клиенту.</p>
          )}
        </div>
      )}
    </div>
  )
}
