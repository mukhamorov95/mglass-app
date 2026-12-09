'use client'

// Б13: взаиморасчёты. По каждому поставщику: сколько выставлено закупками,
// сколько отмечено оплаченным в закупках, сколько реально ушло деньгами и что
// висит в заявках. Расхождение «по закупкам» и «деньгами» не сглаживаем — это
// и есть то, что нужно увидеть.

import { useCallback, useEffect, useState } from 'react'
import { applyFilters, EMPTY_FILTERS, filtersActive, type Filters } from '@/lib/accounting/listFilter'
import { ListFilters } from './ListFilters'

type Row = {
  name: string; ordered: number; paidPurchase: number; paidCash: number
  openRequests: number; lastOp: string | null; balance: number
}
type Totals = { ordered: number; paidPurchase: number; paidCash: number; debt: number; prepaid?: number; openRequests: number }

const RUB = (n: number) => Math.round(n).toLocaleString('ru-RU') + ' ₽'
const DD = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(2, 4)}`

export function CounterpartiesTab({ unit, from }: { unit: 'ip' | 'ooo'; from: string }) {
  const [items, setItems] = useState<Row[]>([])
  const [totals, setTotals] = useState<Totals | null>(null)
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    const r = await fetch(`/api/accounting/counterparties?unit=${unit}&from=${from}`)
    if (r.ok) {
      const j = await r.json()
      setItems(j.items as Row[])
      setTotals(j.totals as Totals)
    }
    setLoading(false)
  }, [unit, from])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load() }, [load])

  if (loading) return <p className="text-[13px] text-[#9a9a95] py-6 text-center">Загрузка…</p>

  // Сумма фильтра — сальдо по модулю: «кому должны больше 100 000» и «кому переплатили».
  const shown = applyFilters(items, filters, i => ({
    text: [i.name],
    amount: i.balance,
    status: i.balance > 1 ? 'debt' : i.balance < -1 ? 'prepaid' : 'closed',
    date: i.lastOp,
  }))
  const list = shown.rows
  const active = filtersActive(filters)
  // Карточки сверху при фильтре считаются по видимым строкам, иначе итог не сходится со списком.
  const view: Totals | null = !active ? totals : {
    ordered: list.reduce((s, r) => s + r.ordered, 0),
    paidPurchase: list.reduce((s, r) => s + r.paidPurchase, 0),
    paidCash: list.reduce((s, r) => s + r.paidCash, 0),
    debt: list.reduce((s, r) => s + Math.max(0, r.balance), 0),
    prepaid: list.reduce((s, r) => s + Math.max(0, -r.balance), 0),
    openRequests: list.reduce((s, r) => s + r.openRequests, 0),
  }

  return (
    <div className="space-y-3">
      {view && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {([
            ['Заказано', view.ordered, null],
            ['Оплачено в закупках', view.paidPurchase, null],
            ['Ушло деньгами', view.paidCash, null],
            ['Долг поставщикам', view.debt, (view.prepaid ?? 0) > 0 ? `наша предоплата ${RUB(view.prepaid ?? 0)}` : null],
          ] as const).map(([label, v, hint]) => (
            <div key={label} className="bg-white rounded-xl border border-[#e4e4e0] px-3 py-2.5">
              <p className="text-[11px] uppercase tracking-widest text-[#9a9a95]">{label}</p>
              <p className="text-[15px] font-mono font-semibold text-[#111110] mt-0.5">{RUB(v)}</p>
              {hint && <p className="text-[10px] text-[#9a9a95] mt-0.5">{hint}</p>}
            </div>
          ))}
        </div>
      )}

      <ListFilters value={filters} onChange={setFilters}
        statuses={[{ value: 'debt', label: 'должны мы' }, { value: 'prepaid', label: 'наша предоплата' }, { value: 'closed', label: 'закрыто' }]}
        placeholder="Поиск по контрагенту"
        shown={list.length} total={items.length} unknown={shown.unknown}
        unknownLabel="нет последнего платежа" />

      {/* У4: на телефоне таблица из шести колонок уезжала вбок — там тот же список карточками. */}
      <div className="sm:hidden space-y-2">
        {list.length === 0 && (
          <div className="bg-white rounded-xl border border-[#e4e4e0] px-4 py-8 text-center text-[13px] text-[#9a9a95]">Ничего не найдено</div>
        )}
        {list.slice(0, 200).map(r => {
          const mismatch = Math.abs(r.paidPurchase - r.paidCash) > 1 && r.ordered > 0 && r.paidCash > 0
          return (
            <div key={r.name} className="bg-white rounded-xl border border-[#e4e4e0] px-4 py-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[14px] text-[#111110] font-medium">{r.name}</span>
                <span className={`text-[14px] font-mono font-semibold whitespace-nowrap ${
                  r.balance > 1 ? 'text-amber-700' : r.balance < -1 ? 'text-emerald-700' : 'text-[#9a9a95]'}`}>
                  {Math.abs(r.balance) < 1 ? '0' : RUB(r.balance)}
                </span>
              </div>
              {r.lastOp && <p className="text-[11px] text-[#9a9a95] mt-0.5">последний платёж {DD(r.lastOp)}</p>}
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 mt-2 text-[12px]">
                <span className="text-[#9a9a95]">Заказано</span>
                <span className="text-right font-mono text-[#6b6b66]">{r.ordered ? RUB(r.ordered) : '—'}</span>
                <span className="text-[#9a9a95]">Оплачено</span>
                <span className="text-right font-mono text-[#6b6b66]">{r.paidPurchase ? RUB(r.paidPurchase) : '—'}</span>
                <span className="text-[#9a9a95]">Деньгами</span>
                <span className={`text-right font-mono ${mismatch ? 'text-amber-700' : 'text-[#6b6b66]'}`}>
                  {r.paidCash ? RUB(r.paidCash) : '—'}
                </span>
                {r.openRequests > 0 && (
                  <>
                    <span className="text-[#9a9a95]">Заявки</span>
                    <span className="text-right font-mono text-[#6b6b66]">{RUB(r.openRequests)}</span>
                  </>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <div className="hidden sm:block bg-white rounded-xl border border-[#e4e4e0] overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-[11px] uppercase tracking-widest text-[#9a9a95]">
              <th className="text-left font-medium px-4 py-2">Контрагент</th>
              <th className="text-right font-medium px-3 py-2">Заказано</th>
              <th className="text-right font-medium px-3 py-2">Оплачено</th>
              <th className="text-right font-medium px-3 py-2">Деньгами</th>
              <th className="text-right font-medium px-3 py-2">Заявки</th>
              <th className="text-right font-medium px-4 py-2">Сальдо</th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-[#9a9a95]">Ничего не найдено</td></tr>
            )}
            {list.slice(0, 200).map(r => {
              const mismatch = Math.abs(r.paidPurchase - r.paidCash) > 1 && r.ordered > 0 && r.paidCash > 0
              return (
                <tr key={r.name} className="border-t border-[#f0f0ee]">
                  <td className="px-4 py-2">
                    <span className="text-[#111110]">{r.name}</span>
                    {r.lastOp && <span className="text-[11px] text-[#9a9a95] block">последний платёж {DD(r.lastOp)}</span>}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-[#6b6b66]">{r.ordered ? RUB(r.ordered) : '—'}</td>
                  <td className="px-3 py-2 text-right font-mono text-[#6b6b66]">{r.paidPurchase ? RUB(r.paidPurchase) : '—'}</td>
                  <td className={`px-3 py-2 text-right font-mono ${mismatch ? 'text-amber-700' : 'text-[#6b6b66]'}`}
                    title={mismatch ? 'Расходится с отметками в закупках' : undefined}>
                    {r.paidCash ? RUB(r.paidCash) : '—'}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-[#6b6b66]">{r.openRequests ? RUB(r.openRequests) : '—'}</td>
                  <td className={`px-4 py-2 text-right font-mono font-semibold ${
                    r.balance > 1 ? 'text-amber-700' : r.balance < -1 ? 'text-emerald-700' : 'text-[#9a9a95]'}`}>
                    {Math.abs(r.balance) < 1 ? '0' : RUB(r.balance)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <p className="text-[11px] text-[#9a9a95]">
        Сальдо = заказано минус оплачено по закупкам. Колонка «деньгами» — операции ДДС по этому контрагенту
        с начала года; если она расходится с «оплачено», значение подсвечено — значит, отметки в закупках и
        деньги разошлись.
      </p>
    </div>
  )
}
