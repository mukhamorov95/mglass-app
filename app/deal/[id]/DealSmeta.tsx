'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { sendOrToast, toast } from '@/lib/toast'
import type { MissingItem, ClientItem } from '@/lib/deals/smetaHandoff'

// Блок «Сметчик» в документах сделки: передать сделку сметчику и увидеть результат.
// Цена считается на сервере формулой сметчика от ИП; себестоимость приходит внутренним
// ролям (seeCost: руководство, сметчик, менеджер, закупщик). Клиенту — только КП.

type Est = {
  id: number; status: 'requested' | 'questions' | 'estimated' | 'kp_draft' | 'cancelled'
  request_note: string | null; requested_by_name: string | null; missing: MissingItem[]
  questions: { q: string; answer: string | null; answered_by: string | null }[] | null
  lines?: { item: string; label: string; amount: number; own?: boolean }[]
  items: ClientItem[] | null; cost?: number | null; price_target: number | null; price_min: number | null
  margin_target: number | null; margin_min: number | null; estimate_note: string | null
  estimated_by: string | null; estimated_at: string | null; kp_id: number | null; created_at: string
  // Сметчик считает сам на подписке Claude (lib/deals/smetchikFire.ts): когда запущен, когда взял, сбой запуска.
  agent_fired_at?: string | null; agent_run_at?: string | null; agent_error?: string | null
}

const fmt = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`
const when = (s: string) => new Date(s).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

export default function DealSmeta({ dealId, onKp }: { dealId: number; onKp: () => void }) {
  const sending = useRef(false)
  const requestKey = useRef<string | null>(null)
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const [answers, setAnswers] = useState<Record<number, string>>({})
  const [uploading, setUploading] = useState(false)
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
  // Пока заявка ждёт сметы — проверяем раз в 20 с: смета и вопросы появятся без перезагрузки.
  const waiting = list?.[0]?.status === 'requested'
  useEffect(() => {
    if (!waiting) return
    const t = setInterval(() => { if (document.visibilityState === 'visible') load() }, 20_000)
    return () => clearInterval(t)
  }, [waiting, load])

  async function request() {
    if (sending.current || !list || waiting || list[0]?.status === 'questions') return
    sending.current = true
    requestKey.current ??= crypto.randomUUID()
    setBusy(true)
    try {
      const r = await sendOrToast('Сделка не передана сметчику', `/api/deals/${dealId}/smeta`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note, requestKey: requestKey.current }),
      }, 'Нажмите «Передать» ещё раз')
      if (r) {
        const j = await r.json().catch(() => ({})) as { missing?: MissingItem[] }
        const blocking = (j.missing ?? []).filter(m => m.blocking)
        if (blocking.length) toast.error('Передано, но сметчику не хватает данных', { detail: blocking.map(m => m.label).join('; ') })
        else toast.success('Передано сметчику', { detail: 'Заявка в очереди. Результат появится в сделке, даже если закрыть карточку.' })
        setOpen(false); setNote(''); await load(); requestKey.current = null; onKp()
      }
    } finally { sending.current = false; setBusy(false) }
  }

  // Фото или эскиз с габаритами — в файлы сделки, оттуда его читает сметчик.
  async function uploadPhoto(file: File) {
    setUploading(true)
    try {
      const fd = new FormData(); fd.append('file', file); fd.append('kind', 'drawing')
      const r = await sendOrToast(`Файл «${file.name}» не загружен`, `/api/deals/${dealId}/files`, { method: 'POST', body: fd }, 'Выберите файл ещё раз')
      if (r) { toast.success('Фото приложено к сделке', { detail: 'Сметчик снимет с него размеры. Теперь «Передать сметчику».' }); onKp() }
    } finally { setUploading(false) }
  }

  async function sendAnswers() {
    setBusy(true)
    try {
      const r = await sendOrToast('Ответы не сохранены', `/api/deals/${dealId}/smeta`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answers }),
      }, 'Ответы остались в полях — нажмите «Ответить» ещё раз')
      if (r) { setAnswers({}); toast.success('Ответы у сметчика', { detail: 'Если ответили на всё — он сразу считает дальше.' }); await load() }
    } finally { setBusy(false) }
  }

  const last = list?.[0] ?? null
  const STATUS: Record<Est['status'], string> = {
    requested: 'ждёт сметы', questions: 'сметчик спрашивает', estimated: 'смета готова', kp_draft: 'черновик КП готов', cancelled: 'отменено',
  }

  return (
    <div className="bg-white border border-[#e4e4e0] rounded-lg overflow-hidden">
      <div className="px-5 py-3 border-b border-[#f0f0ec] flex items-center justify-between gap-3">
        <p className="text-[12px] font-semibold text-[#9a9a95] uppercase tracking-wider">
          Сметчик{last ? <span className="normal-case tracking-normal font-normal ml-2 text-[#6b6b66]">· {STATUS[last.status]}</span> : null}
        </p>
        <span className="flex items-center gap-2">
        <label className={`text-[12px] font-semibold px-3 py-1.5 rounded-lg border border-[#e4e4e0] text-[#111110] hover:border-[#111110] ${uploading ? 'opacity-50 cursor-default' : 'cursor-pointer'}`}>
          {uploading ? 'Загружаю…' : 'Фото с размерами'}
          <input type="file" accept="image/*,application/pdf" className="hidden" disabled={uploading}
            onChange={e => { const f = e.target.files?.[0]; if (f) uploadPhoto(f); e.target.value = '' }} />
        </label>
        <button disabled={busy || !list || waiting || last?.status === 'questions'} onClick={request}
          className="text-[12px] font-semibold px-3 py-1.5 rounded-lg border border-[#111110] disabled:opacity-50">
          {busy ? 'Передаю…' : waiting || last?.status === 'questions' ? 'Заявка передана' : 'Передать сметчику'}
        </button>
        </span>
      </div>

      {list && !waiting && last?.status !== 'questions' && (<>
        <button className="px-5 py-1 text-xs underline" onClick={() => setOpen(v => !v)}>{open ? 'Скрыть комментарий' : 'Добавить комментарий'}</button>
        <div className="touch-pan-y select-none px-5 py-2 text-xs text-[#6b6b66]"
          onPointerDown={e => { if (!e.isPrimary || e.button !== 0) return; swipe.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId) }}
          onPointerCancel={() => { swipe.current = null }}
          onPointerUp={e => {
            const start = swipe.current
            swipe.current = null
            if (start && e.clientX - start.x >= 72 && Math.abs(e.clientY - start.y) <= 32) void request()
          }}>Свайп вправо для передачи сметчику →</div></>
      )}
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
      : !last ? <p className="px-5 py-4 text-[13px] text-[#9a9a95]">Смету ещё не заказывали. Приложите фото или эскиз с габаритами и нажмите «Передать сметчику»: он снимет размеры, спросит, если что-то неясно, посчитает цену и соберёт черновик КП.</p>
      : (
        <div className="px-5 py-3 space-y-2">
          <p className="text-[11px] text-[#9a9a95]">
            Заявка {when(last.created_at)}{last.requested_by_name ? ` · ${last.requested_by_name}` : ''}
            {last.estimated_at ? ` · смета ${when(last.estimated_at)}${last.estimated_by ? ` · ${last.estimated_by}` : ''}` : ''}
          </p>
          {last.request_note && <p className="text-[12.5px] text-[#4b4b47]">«{last.request_note}»</p>}
          {last.status === 'requested' && (
            last.agent_error ? <p className="text-[12.5px] text-[#a15c07]">{last.agent_error}</p>
            : last.agent_run_at ? <p className="text-[12.5px] text-[#1f5fbf]">Сметчик считает · взял в {when(last.agent_run_at).slice(-5)}.</p>
            : last.agent_fired_at ? <p className="text-[12.5px] text-[#1f5fbf]">Заявка в очереди с {when(last.agent_fired_at).slice(-5)}.</p>
            : <p className="text-[12.5px] text-[#6b6b66]">В очереди — сметчик возьмёт при ближайшей проверке.</p>
          )}

          {(last.status === 'requested' || last.status === 'questions') && last.missing.length > 0 && (
            <ul className="text-[12.5px] space-y-0.5">
              {last.missing.map(m => (
                <li key={m.key} className={m.blocking ? 'text-[#b42318]' : 'text-[#a15c07]'}>{m.blocking ? '✕' : '!'} {m.label}</li>
              ))}
            </ul>
          )}

          {last.questions && last.questions.length > 0 && (
            <div className="rounded-lg border border-[#e8b86a] bg-[#fdf3e1] px-3 py-2 space-y-2">
              <p className="text-[12px] font-semibold text-[#a15c07]">Сметчик спрашивает</p>
              {last.questions.map((x, i) => (
                <div key={i} className="space-y-1">
                  <p className="text-[13px] text-[#111110]">{x.q}</p>
                  {x.answer
                    ? <p className="text-[12.5px] text-[#1f7a3f]">— {x.answer}{x.answered_by ? ` · ${x.answered_by}` : ''}</p>
                    : last.status === 'questions' && (
                      <input value={answers[i] ?? ''} onChange={e => setAnswers(a => ({ ...a, [i]: e.target.value }))} placeholder="Ответ"
                        className="w-full bg-white border border-[#e4e4e0] rounded-lg px-3 py-1.5 text-[13px] outline-none focus:border-[#111110]" />
                    )}
                </div>
              ))}
              {last.status === 'questions' && (
                <button onClick={sendAnswers} disabled={busy || !Object.values(answers).some(v => v.trim())}
                  className="text-[12.5px] font-semibold px-3 py-1.5 rounded-lg bg-[#111110] text-white hover:bg-[#2a2a28] disabled:opacity-40">
                  {busy ? '…' : 'Ответить'}
                </button>
              )}
            </div>
          )}

          {last.price_target != null && (
            <div className="rounded-lg bg-[#f5f5f3] px-3 py-2 text-[13px] space-y-1">
              <p className="flex justify-between gap-3"><span>Цена клиенту (маржа {last.margin_target ?? 40}%)</span><b className="tabular-nums">{fmt(Number(last.price_target))}</b></p>
              {last.price_min != null && <p className="flex justify-between gap-3 text-[#6b6b66]"><span>Минимум (маржа {last.margin_min ?? 30}%) — ниже только с согласия владельца</span><span className="tabular-nums">{fmt(Number(last.price_min))}</span></p>}
              {seeCost && last.cost != null && <p className="flex justify-between gap-3 text-[#6b6b66]"><span>Себестоимость с браком</span><span className="tabular-nums">{fmt(Number(last.cost))}</span></p>}
            </div>
          )}
          {seeCost && !!last.lines?.length && <details className="text-[12.5px]">
            <summary>Из чего состоит себестоимость MGlass</summary>
            {last.lines.map((line, i) => <p key={i}>{line.item} · {line.label} — {fmt(line.amount)}{line.own ? ' (оклад, справочно)' : ''}</p>)}
          </details>}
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
