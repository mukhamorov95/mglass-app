'use client'

// У8: «вот это точно вот это». Пачка показывает, куда уйдут деньги, группами по статьям,
// и ждёт одного «да». Остальное остаётся человеку списком с причиной, а не общим числом.
// Записывает по правилам справочника — не по догадке, и только то, что показала.

import { useCallback, useEffect, useState } from 'react'
import { loadJson, sendOrToast, toast } from '@/lib/toast'

type Group = { fund_id: number; subfund_id: number | null; fund: string; subfund: string | null; rows: number; amount: number; counterparties: string[] }
type Ask = { reason: string; label: string; count: number }
type Last = { id: number; created_at: string; created_by_name: string | null; rows_count: number; amount_in: number; amount_out: number }
type Plan = { total: number; take: number; groups: Group[]; ask: Ask[]; last: Last | null }

const RUB = (n: number) => Math.round(n).toLocaleString('ru-RU') + ' ₽'

export default function BatchPost({ unit, onDone, onRules }: {
  unit: 'ip' | 'ooo'; onDone: () => void; onRules?: () => void
}) {
  const [plan, setPlan] = useState<Plan | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  // Что разнесено пачкой за сутки — хоть человеком, хоть агентом ночью. Отменить
  // должно быть можно и утром, а не только в ту же минуту.
  const [justDone, setJustDone] = useState<number | null>(null)

  const load = useCallback(() => {
    loadJson<Plan>(`/api/accounting/bank/batch?unit=${unit}`).then(r => {
      if (r.error !== null) { setError(r.error); setPlan(null); return }
      setError(null); setPlan(r.data)
    })
  }, [unit])

  useEffect(load, [load])

  // Пачки нет — строк с правилами нет. Это не ошибка и не повод занимать экран.
  if (error) {
    return (
      <div className="px-3 py-2 rounded-lg bg-amber-50 text-amber-800 text-[13px] flex items-center justify-between gap-3">
        <span>Разнесение по правилам не посчиталось: {error}</span>
        <button onClick={load} className="underline flex-shrink-0">повторить</button>
      </div>
    )
  }
  if (!plan || (plan.total === 0 && !plan.last)) return null
  const last = plan.last

  const apply = async () => {
    setBusy(true)
    const res = await sendOrToast('Разнести пачкой не вышло', '/api/accounting/bank/batch', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ unit, expected: plan.take }),
    }, 'Список мог измениться — откройте его заново')
    setBusy(false)
    if (!res) { load(); return }
    const data = await res.json().catch(() => null) as { batch_id: number; done: number; failed?: { error: string }[] } | null
    if (!data) { toast.error('Пачка записана, но ответ не прочитан', { detail: 'Обновите список, прежде чем разносить ещё раз' }); return }
    setJustDone(data.batch_id)
    const failed = data.failed ?? []
    if (failed.length) {
      toast.error(`Разнесено ${data.done}, не вышло ${failed.length}`, { detail: failed.slice(0, 3).map(f => f.error).join('; ') })
    } else {
      toast.success(`Разнесено ${data.done} строк`)
    }
    setOpen(false)
    load()
    onDone()
  }

  const revert = async (batchId: number) => {
    setBusy(true)
    const res = await sendOrToast('Откат не прошёл', '/api/accounting/bank/batch', {
      method: 'PATCH', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ batch_id: batchId }),
    })
    setBusy(false)
    if (!res) return
    const data = await res.json().catch(() => null) as { removed: number; rows_back: number; kept: number } | null
    setJustDone(null)
    if (data) {
      toast.success(`Отменено ${data.removed} операций, строк вернулось в работу ${data.rows_back}`,
        data.kept ? { detail: `${data.kept} операций оставлены: к ним привязан платёж` } : undefined)
    }
    load()
    onDone()
  }

  return (
    <div className="bg-white rounded-xl border border-[#e4e4e0] p-4">
      {last && (
        <div className="mb-3 px-3 py-2 rounded-lg bg-emerald-50 text-emerald-800 text-[13px] flex flex-wrap items-center justify-between gap-2">
          <span>
            {justDone === last.id ? 'Пачка записана' : `Разнёс${last.created_by_name === 'Агент бухгалтерии' ? ' агент бухгалтерии' : last.created_by_name ? ` ${last.created_by_name}` : ''}`}
            : {last.rows_count} строк в ОДДС
            {last.amount_in > 0 ? ` · приход ${RUB(Number(last.amount_in))}` : ''}
            {last.amount_out > 0 ? ` · расход ${RUB(Number(last.amount_out))}` : ''}
          </span>
          <button onClick={() => void revert(last.id)} disabled={busy}
            className="underline flex-shrink-0 disabled:opacity-50">отменить пачку</button>
        </div>
      )}

      {plan.total === 0 ? (
        <p className="text-[13px] text-[#9a9a95]">Неразнесённых строк нет.</p>
      ) : plan.take === 0 ? (
        <>
          <p className="text-[14px] text-[#111110] font-medium">Разнести пачкой пока нечего</p>
          <p className="text-[12px] text-[#9a9a95] mt-1">
            Из {plan.total} строк ни одна не закрыта правилом. Правило — это «у этого поставщика
            покупаем металл, фонд такой-то»: заведите их один раз, и выписка будет разноситься сама.
          </p>
          {onRules && (
            <button onClick={onRules} className="mt-2.5 px-3 py-1.5 rounded-lg border border-[#111110] text-[12px] font-medium text-[#111110]">
              Завести правила →
            </button>
          )}
        </>
      ) : (
        <>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[14px] text-[#111110] font-medium">
                {plan.take} из {plan.total} строк разнесу так
              </p>
              <p className="text-[12px] text-[#9a9a95] mt-1">
                По правилам справочника — по ИНН контрагента. Проверьте и подтвердите;
                отменить пачку целиком можно сразу после записи.
              </p>
            </div>
            <button onClick={() => setOpen(v => !v)}
              className="px-3 py-1.5 rounded-lg border border-[#e4e4e0] text-[12px] text-[#6b6b66] flex-shrink-0">
              {open ? 'свернуть' : 'показать'}
            </button>
          </div>

          {open && (
            <div className="mt-3 space-y-2">
              {plan.groups.map(g => (
                <div key={`${g.fund_id}|${g.subfund_id ?? 0}`} className="border border-[#f0f0ee] rounded-lg px-3 py-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[13px] text-[#111110]">
                      {g.fund}{g.subfund ? ` · ${g.subfund}` : ''}
                    </span>
                    <span className="text-[13px] font-mono text-[#111110] whitespace-nowrap">{RUB(g.amount)}</span>
                  </div>
                  <p className="text-[12px] text-[#9a9a95] mt-0.5">
                    {g.rows} строк · {g.counterparties.slice(0, 3).join(', ')}
                    {g.counterparties.length > 3 ? ` и ещё ${g.counterparties.length - 3}` : ''}
                  </p>
                </div>
              ))}
            </div>
          )}

          <button onClick={() => void apply()} disabled={busy}
            className="mt-3 px-4 py-2 rounded-lg bg-[#111110] text-white text-[13px] font-medium disabled:opacity-50">
            {busy ? 'Записываю…' : `Да, разнести ${plan.take}`}
          </button>
        </>
      )}

      {plan.ask.length > 0 && (
        <div className="mt-3 pt-3 border-t border-[#f0f0ee]">
          <p className="text-[12px] text-[#6b6b66]">Остальное решает человек:</p>
          <ul className="mt-1 space-y-0.5">
            {plan.ask.map(a => (
              <li key={a.reason} className="text-[12px] text-[#9a9a95]">
                {a.count} — {a.label}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
