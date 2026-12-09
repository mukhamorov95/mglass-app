'use client'

// Две плитки — ИП и ООО — над движением денег: видно обе организации сразу, а не только ту,
// что выбрана переключателем. Пустая сторона объясняет себя словами: месяц без выписки и
// месяц без денег — разные вещи, а выглядели одинаково.

import { useCallback, useEffect, useState } from 'react'
import { loadJson } from '@/lib/toast'
import { emptyReason, monthMoney, partialNote, type MonthEntry } from '@/lib/accounting/moneyMonth'

type Side = { unit: 'ip' | 'ooo'; lastDate?: string | null; rows?: number; waiting?: number; error?: string }
type Summary = { ip: Side; ooo: Side }

const LABEL = { ip: 'ИП', ooo: 'ООО' } as const
const RUB = (n: number) => Math.round(n).toLocaleString('ru-RU') + ' ₽'

export default function MoneyMonthCards({ entries, month, unit, onUnit }: {
  entries: MonthEntry[]; month: string; unit: 'ip' | 'ooo'; onUnit: (u: 'ip' | 'ooo') => void
}) {
  const [sum, setSum] = useState<Summary | null>(null)
  const [sumError, setSumError] = useState<string | null>(null)

  const load = useCallback(() => {
    loadJson<{ summary: Summary }>('/api/accounting/bank?summary=1').then(r => {
      if (r.error !== null) { setSumError(r.error); return }
      setSumError(null); setSum(r.data.summary)
    })
  }, [])
  useEffect(load, [load])

  const sides = monthMoney(entries)

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
      {sides.map(s => {
        const side = sum?.[s.unit]
        const last = side?.error ? null : side?.lastDate ?? null
        // Пока сводка не пришла, причину пустоты не выдумываем — скажем только то, что знаем.
        const why = sum ? emptyReason(s, last, month) : (s.rows === 0 ? 'операций за месяц нет' : null)
        const partial = sum ? partialNote(s, last, month) : null
        const active = s.unit === unit
        return (
          <button key={s.unit} onClick={() => onUnit(s.unit)}
            className={`text-left bg-white rounded-xl border p-4 ${active ? 'border-[#111110]' : 'border-[#e4e4e0]'}`}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[14px] font-semibold text-[#111110]">{LABEL[s.unit]}</span>
              {s.rows > 0 && (
                <span className={`text-[14px] font-mono font-semibold ${s.diff >= 0 ? 'text-emerald-700' : 'text-[#111110]'}`}>
                  {s.diff >= 0 ? '+' : '−'}{RUB(Math.abs(s.diff))}
                </span>
              )}
            </div>
            {s.rows > 0 ? (
              <>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 mt-2 text-[12px]">
                  <span className="text-[#9a9a95]">Пришло</span>
                  <span className="text-right font-mono text-emerald-700">{RUB(s.income)}</span>
                  <span className="text-[#9a9a95]">Ушло</span>
                  <span className="text-right font-mono text-[#6b6b66]">{RUB(s.outcome)}</span>
                </div>
                <p className="text-[11px] text-[#9a9a95] mt-1.5">
                  {s.rows} операций{partial ? ` · ${partial}` : ''}
                </p>
              </>
            ) : (
              <p className="text-[12px] text-[#9a9a95] mt-2">{why}</p>
            )}
            {side?.error && <p className="text-[11px] text-amber-700 mt-1">состояние выписки не прочитано</p>}
          </button>
        )
      })}
      {sumError && (
        <p className="sm:col-span-2 text-[12px] text-amber-800 bg-amber-50 rounded-lg px-3 py-2">
          Состояние выписок не загрузилось ({sumError}) — пустой месяц сейчас без объяснения причины.
        </p>
      )}
    </div>
  )
}
