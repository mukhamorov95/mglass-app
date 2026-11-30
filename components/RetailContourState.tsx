'use client'

import { useEffect, useState } from 'react'

// Строка под заголовком «Сделки» и «Расчёты»: сколько розничной работы этого месяца
// прошло через приложение против книги продаж. Пустой список без этой строки читается
// как «продаж не было», а продажи идут — просто пишутся в AmoCRM и в книгу (этап Д6).

type State = { month: string; deals: number; calculations: number; sales: number }
const MONTHS = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре']

export default function RetailContourState({ what }: { what: 'deals' | 'calculations' }) {
  const [s, setS] = useState<State | null>(null)
  useEffect(() => {
    void fetch('/api/retail-state').then(r => r.ok ? r.json() : null).then(d => setS(d as State | null)).catch(() => {})
  }, [])
  if (!s || s.sales === 0) return null

  const mine = what === 'deals' ? s.deals : s.calculations
  const label = what === 'deals' ? 'сделок' : 'расчётов'
  const share = Math.round((mine / s.sales) * 100)
  if (share >= 50) return null

  const month = MONTHS[Number(s.month.slice(5)) - 1]
  return (
    <p className="text-[12px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-2 max-w-[620px]">
      Розница ведётся не здесь: в {month} {label} в приложении {mine}, продаж в книге {s.sales}.
      Просчёт и переписка идут в AmoCRM, этот экран их не знает — переход в приложение
      запланирован отдельным маршрутом (С2).
    </p>
  )
}
