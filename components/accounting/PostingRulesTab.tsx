'use client'

// У3 и У9: справочник «контрагент → фонд · подфонд» по ИНН и кандидаты из повторов.
// Правило — заготовка: деньги в ОДДС попадают только после подтверждения человеком
// (вкладка «Выписка», блок «разнести пачкой»).

import { useCallback, useEffect, useState } from 'react'
import { loadJson, sendOrToast, toast } from '@/lib/toast'

type Rule = {
  id: number; unit: string; direction: 'in' | 'out'; inn: string
  counterparty_sample: string | null; fund_id: number; subfund_id: number | null
  account: string | null; note: string | null; auto: boolean
  created_by_name?: string | null; updated_by_name?: string | null
}
type Candidate = {
  direction: 'in' | 'out'; inn: string; counterparty_sample: string | null
  fund_id: number; subfund_id: number | null; account: string | null; times: number
}
type Fund = { id: number; name: string }
type Subfund = { id: number; fund_id: number; name: string }
type Data = { rules: Rule[]; candidates: Candidate[]; funds: Fund[]; subfunds: Subfund[]; fundsError: string | null }

const DIR: Record<'in' | 'out', string> = { in: 'приход', out: 'расход' }

export default function PostingRulesTab({ unit }: { unit: 'ip' | 'ooo' }) {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState<{ inn: string; direction: 'in' | 'out'; name: string; fund: number; sub: number; auto: boolean } | null>(null)

  const load = useCallback(() => {
    loadJson<Data>(`/api/accounting/posting-rules?unit=${unit}`).then(r => {
      if (r.error !== null) { setError(r.error); return }
      setError(null); setData(r.data)
    })
  }, [unit])

  useEffect(load, [load])

  const save = async (body: Record<string, unknown>) => {
    setBusy(true)
    const res = await sendOrToast('Правило не сохранено', '/api/accounting/posting-rules', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ unit, ...body }),
    })
    setBusy(false)
    if (!res) return
    toast.success('Правило сохранено')
    setForm(null)
    load()
  }

  const remove = async (id: number) => {
    setBusy(true)
    const res = await sendOrToast('Правило не удалено', `/api/accounting/posting-rules?id=${id}`, { method: 'DELETE' })
    setBusy(false)
    if (!res) return
    toast.success('Правило удалено')
    load()
  }

  if (error) {
    return (
      <div className="px-3 py-2 rounded-lg bg-red-50 text-red-700 text-[13px] flex items-center justify-between gap-3">
        <span>Справочник не загрузился: {error}</span>
        <button onClick={load} className="underline flex-shrink-0">повторить</button>
      </div>
    )
  }
  if (!data) return <p className="text-[13px] text-[#9a9a95] py-6 text-center">Загрузка…</p>

  const fundName = new Map(data.funds.map(f => [f.id, f.name]))
  const subName = new Map(data.subfunds.map(f => [f.id, f.name]))
  const subsOf = (fundId: number) => data.subfunds.filter(s => s.fund_id === fundId)
  const where = (fund: number, sub: number | null) =>
    `${fundName.get(fund) ?? `фонд ${fund}`}${sub ? ` · ${subName.get(sub) ?? ''}` : ''}`

  return (
    <div className="space-y-3">
      <div className="bg-white rounded-xl border border-[#e4e4e0] p-4">
        <p className="text-[14px] text-[#111110] font-medium">Правила разнесения</p>
        <p className="text-[12px] text-[#9a9a95] mt-1">
          «У этого поставщика покупаем металл — фонд такой-то». Правило ищется по ИНН, поэтому
          не путается в написании названия. Записью денег оно не является: разносит выписку
          пачкой человек, одним подтверждением на вкладке «Выписка».
        </p>
        <button onClick={() => setForm({ inn: '', direction: 'out', name: '', fund: 0, sub: 0, auto: true })}
          className="mt-2.5 px-3 py-1.5 rounded-lg border border-[#111110] text-[12px] font-medium text-[#111110]">
          Добавить правило
        </button>
      </div>

      {form && (
        <div className="bg-white rounded-xl border border-[#111110] p-4 space-y-2.5">
          <div className="flex flex-wrap gap-2">
            <input value={form.inn} onChange={e => setForm({ ...form, inn: e.target.value })}
              placeholder="ИНН контрагента" inputMode="numeric"
              className="w-full sm:w-[180px] border border-[#e4e4e0] rounded-lg px-2.5 py-1.5 text-[13px] font-mono" />
            <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}
              placeholder="как называется в выписке"
              className="flex-1 min-w-[160px] border border-[#e4e4e0] rounded-lg px-2.5 py-1.5 text-[13px]" />
            <select value={form.direction} onChange={e => setForm({ ...form, direction: e.target.value as 'in' | 'out' })}
              className="border border-[#e4e4e0] rounded-lg px-2.5 py-1.5 text-[13px]">
              <option value="out">расход</option>
              <option value="in">приход</option>
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            <select value={form.fund} onChange={e => setForm({ ...form, fund: Number(e.target.value), sub: 0 })}
              className="flex-1 min-w-[160px] border border-[#e4e4e0] rounded-lg px-2.5 py-1.5 text-[13px]">
              <option value={0}>фонд…</option>
              {data.funds.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
            <select value={form.sub} onChange={e => setForm({ ...form, sub: Number(e.target.value) })}
              disabled={!form.fund}
              className="flex-1 min-w-[160px] border border-[#e4e4e0] rounded-lg px-2.5 py-1.5 text-[13px] disabled:opacity-50">
              <option value={0}>подфонд (если есть)</option>
              {subsOf(form.fund).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <label className="flex items-center gap-2 text-[12px] text-[#6b6b66]">
            <input type="checkbox" checked={form.auto} onChange={e => setForm({ ...form, auto: e.target.checked })} />
            предлагать такие строки к разнесению пачкой
          </label>
          <div className="flex gap-2">
            <button disabled={busy || !form.fund || form.inn.replace(/\D/g, '').length < 10}
              onClick={() => void save({ inn: form.inn, direction: form.direction, counterparty_sample: form.name, fund_id: form.fund, subfund_id: form.sub || null, auto: form.auto })}
              className="px-4 py-2 rounded-lg bg-[#111110] text-white text-[13px] font-medium disabled:opacity-50">
              Сохранить
            </button>
            <button onClick={() => setForm(null)} className="px-3 py-2 text-[13px] text-[#6b6b66]">отмена</button>
          </div>
        </div>
      )}

      {data.candidates.length > 0 && (
        <div className="bg-white rounded-xl border border-[#e4e4e0] p-4">
          <p className="text-[14px] text-[#111110] font-medium">Запомнить как правило?</p>
          <p className="text-[12px] text-[#9a9a95] mt-1">
            Этих контрагентов вы разносили одинаково несколько раз подряд. Где разнобой —
            не предлагаем: закреплять случайную ошибку хуже, чем разносить руками.
          </p>
          <div className="mt-2.5 space-y-2">
            {data.candidates.slice(0, 12).map(c => (
              <div key={`${c.direction}|${c.inn}`} className="border border-[#f0f0ee] rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[13px] text-[#111110]">{c.counterparty_sample ?? c.inn}</p>
                  <p className="text-[12px] text-[#9a9a95] mt-0.5">
                    {DIR[c.direction]} · {where(c.fund_id, c.subfund_id)} · так было {c.times} раз
                  </p>
                </div>
                <button disabled={busy}
                  onClick={() => void save({ inn: c.inn, direction: c.direction, counterparty_sample: c.counterparty_sample, fund_id: c.fund_id, subfund_id: c.subfund_id, account: c.account })}
                  className="px-3 py-1.5 rounded-lg border border-[#111110] text-[12px] font-medium text-[#111110] disabled:opacity-50 w-full sm:w-auto">
                  запомнить
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {data.rules.length === 0 ? (
        <div className="bg-white rounded-xl border border-[#e4e4e0] px-4 py-8 text-center text-[13px] text-[#9a9a95]">
          Правил ещё нет
        </div>
      ) : (
        <div className="space-y-2">
          {data.rules.map(r => (
            <div key={r.id} className="bg-white rounded-xl border border-[#e4e4e0] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[14px] text-[#111110]">{r.counterparty_sample ?? r.inn}</p>
                <p className="text-[12px] text-[#9a9a95] mt-0.5">
                  ИНН {r.inn} · {DIR[r.direction]} · {where(r.fund_id, r.subfund_id)}
                  {r.auto ? '' : ' · решать каждый раз'}
                </p>
              </div>
              <button disabled={busy} onClick={() => void remove(r.id)}
                className="text-[12px] text-[#9a9a95] underline disabled:opacity-50">убрать</button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
