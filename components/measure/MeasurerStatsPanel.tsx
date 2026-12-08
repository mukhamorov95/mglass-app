'use client'

// Статистика замерщиков: руководству — рейтинг всех, замерщику — своя карточка
// и место среди коллег. Счёт — lib/measure/stats.ts, отдаёт /api/measure-requests/stats.

import { useEffect, useState } from 'react'
import StaffLeaderboard from '@/components/team-stats/StaffLeaderboard'
import type { StaffStat } from '@/components/team-stats/StaffStatCard'
import { statShares, type MeasurerStat } from '@/lib/measure/stats'
import type { StatPeriod } from '@/lib/team-stats/period'

const rub = (n: number) => Math.round(n).toLocaleString('ru-RU') + ' ₽'
const pctLabel = (v: number | null) => (v == null ? '—' : `${v}%`)

function toCard(s: MeasurerStat, showRank: boolean): StaffStat {
  const sh = statShares(s)
  const hanging = s.overdue + s.issues
  return {
    id: s.id,
    rank: showRank ? s.rank : null,
    name: s.name,
    subtitle: s.ahead ? `впереди на неделю: ${s.ahead}` : 'на неделю замеров нет',
    headline: { label: 'Проведено замеров', value: String(s.done) },
    kpis: [
      { label: 'Новых', value: String(s.doneNew) },
      { label: 'Повторных', value: String(s.doneRepeat) },
      { label: 'Висит', value: String(hanging), tone: hanging ? 'bad' : 'good',
        hint: `не отмечены после времени замера: ${s.overdue}, сложности: ${s.issues}` },
      { label: 'Отмены', value: pctLabel(sh.cancelRate), tone: (sh.cancelRate ?? 0) >= 30 ? 'bad' : 'neutral',
        hint: `отменено ${s.cancelled} из ${s.done + s.cancelled}` },
      { label: 'Оплата на месте', value: pctLabel(sh.onsiteRate), tone: sh.onsiteRate != null && sh.onsiteRate >= 80 ? 'good' : 'neutral',
        hint: `${s.paidOnsite} из ${s.paymentMarked} с отмеченной оплатой` },
      { label: 'С итогом', value: pctLabel(sh.resultRate), tone: sh.resultRate != null && sh.resultRate < 70 ? 'bad' : sh.resultRate != null ? 'good' : 'neutral',
        hint: 'проведённые, где приложены фото/чертёж или записан итог' },
      { label: 'Выезды', value: rub(s.revenue) },
      { label: 'Средний выезд', value: sh.avgCheck == null ? '—' : rub(sh.avgCheck) },
      { label: 'Впереди 7 дн', value: String(s.ahead) },
    ],
  }
}

export default function MeasurerStatsPanel({ mine, refreshKey }: { mine: boolean; refreshKey: number }) {
  const [period, setPeriod] = useState<StatPeriod>('30d')
  const [stats, setStats] = useState<MeasurerStat[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true)
    fetch(`/api/measure-requests/stats?period=${period}`, { cache: 'no-store' })
      .then(async res => {
        const j = await res.json().catch(() => ({}))
        if (!alive) return
        if (!res.ok) { setError(j.error || `Статистика не загрузилась (${res.status})`); return }
        setError(''); setStats(j.stats ?? []); setTotal(j.total ?? 0)
      })
      .catch(() => { if (alive) setError('Статистика не загрузилась — нет связи') })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [period, refreshKey])

  const me = mine ? stats[0] : null
  return (
    <StaffLeaderboard
      title={mine ? '📊 Моя статистика' : '🏆 Рейтинг замерщиков'}
      note={mine
        ? (me && total > 1 ? `Место ${me.rank} из ${total} по проведённым замерам. «Висит» — не отмеченные после времени замера и сложности, без учёта периода.` : null)
        : '«Висит» — сейчас, без учёта периода: время замера прошло, а он не отмечен, плюс сложности. Место — по проведённым.'}
      period={period}
      onPeriod={setPeriod}
      items={stats.map(s => toCard(s, !mine))}
      loading={loading}
      error={error}
      empty={mine ? 'Статистики пока нет.' : 'Замерщиков в приложении нет.'}
    />
  )
}
