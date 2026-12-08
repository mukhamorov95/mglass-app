import { describe, it, expect } from 'vitest'
import { measurerStats, statShares, type StatRow } from '@/lib/measure/stats'
import { buildTomorrowMessage } from '@/lib/measure/tomorrow'
import { periodRange, weekDays } from '@/lib/team-stats/period'

const base: StatRow = {
  id: 0, status: 'done', is_repeat: false, measurer_id: 'a', measurer_name: 'Сергей',
  scheduled_at: '2026-12-05T09:00:00Z', cancelled_at: null, visit_price: 2000, actual_price: null,
  visit_payment: 'onsite', result_note: null, photos: [],
}
const row = (id: number, p: Partial<StatRow>): StatRow => ({ ...base, id, ...p })
const today = '2026-12-08'

describe('периоды', () => {
  it('7 и 30 дней включают сегодня', () => {
    expect(periodRange('7d', today)).toMatchObject({ from: '2026-12-02', to: today })
    expect(periodRange('30d', today)).toMatchObject({ from: '2026-11-09', to: today })
  })
  it('этот и прошлый месяц', () => {
    expect(periodRange('month', today)).toMatchObject({ from: '2026-12-01', to: today, label: 'декабрь' })
    expect(periodRange('prev_month', '2026-01-15')).toMatchObject({ from: '2025-12-01', to: '2025-12-31' })
  })
  it('неделя — семь дней с сегодняшнего', () => {
    expect(weekDays(today)).toEqual(['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14'])
  })
})

describe('статистика замерщиков', () => {
  const range = periodRange('7d', today)
  const rows: StatRow[] = [
    row(1, {}),
    row(2, { is_repeat: true, actual_price: 3000, visit_payment: 'company', photos: ['x'] }),
    row(3, { scheduled_at: '2026-11-01T09:00:00Z' }),                                    // вне периода
    row(4, { status: 'cancelled', cancelled_at: '2026-12-06T10:00:00Z' }),
    row(5, { status: 'scheduled', scheduled_at: '2026-12-07T09:00:00Z' }),               // вчера — не отмечен
    row(6, { status: 'scheduled', scheduled_at: '2026-12-10T09:00:00Z' }),               // впереди
    row(7, { status: 'issue', scheduled_at: '2026-12-08T09:00:00Z' }),
    row(8, { measurer_id: 'b', measurer_name: 'Иван', result_note: 'итог' }),
    row(8, { measurer_id: 'b', measurer_name: 'Иван' }),                                 // дубль id не считается
    row(9, { measurer_id: null }),                                                       // пул
  ]
  const list = measurerStats(rows, [{ id: 'a', name: 'Сергей' }, { id: 'b', name: 'Иван' }, { id: 'c', name: 'Пётр' }], range, today)

  it('считает проведённые, отмены, висящие и впереди', () => {
    const a = list.find(s => s.id === 'a')!
    expect(a).toMatchObject({ done: 2, doneNew: 1, doneRepeat: 1, cancelled: 1, overdue: 1, issues: 1, ahead: 1, revenue: 5000, paidOnsite: 1, paymentMarked: 2, withResult: 1 })
    expect(statShares(a)).toEqual({ cancelRate: 33, onsiteRate: 50, resultRate: 50, avgCheck: 2500 })
  })

  it('место по проведённым, замерщик без замеров — в списке с нулями', () => {
    expect(list.map(s => [s.name, s.rank, s.done])).toEqual([['Сергей', 1, 2], ['Иван', 2, 1], ['Пётр', 3, 0]])
    expect(statShares(list[2])).toEqual({ cancelRate: null, onsiteRate: null, resultRate: null, avgCheck: null })
  })

  it('при равных проведённых выше тот, у кого меньше висит', () => {
    const r = measurerStats([row(1, {}), row(2, { measurer_id: 'b' }), row(3, { status: 'issue' })], [{ id: 'a', name: 'А' }, { id: 'b', name: 'Б' }], range, today)
    expect(r.map(s => s.id)).toEqual(['b', 'a'])
  })
})

describe('задание на завтра', () => {
  it('по времени, с телефоном, адресом и экранированием', () => {
    const text = buildTomorrowMessage({
      name: 'Сергей',
      routeUrl: 'https://yandex.ru/maps/?rtext=~a~b&rtt=auto',
      cabinetUrl: 'https://app.mglass.pro/measurer-cabinet',
      rows: [
        { id: 2, deal_number: '5120', client_name: 'Анна', phone: '+7 900 000-00-02', address: 'Тверская 1', scope: 'зеркало 80x120', notes: 'код <1234>', visit_price: 2000, payer: 'клиент', is_repeat: false, scheduled_at: '2026-12-09T11:00:00Z', duration_min: 90 },
        { id: 1, deal_number: null, client_name: 'Борис', phone: null, address: null, scope: null, notes: null, visit_price: 0, payer: null, is_repeat: true, scheduled_at: '2026-12-09T07:00:00Z', duration_min: null },
      ],
    })
    expect(text).toContain('Сергей, задание на завтра (ср 9 дек)</b> — замеров: 2')
    expect(text.indexOf('Борис')).toBeLessThan(text.indexOf('Анна'))
    expect(text).toContain('<b>1. 10:00</b> · 🔁 повторный · #1 · Борис')
    expect(text).toContain('<b>2. 14:00–15:30</b> · 5120 · Анна')
    expect(text).toContain('💬 код &lt;1234&gt;')
    expect(text).toContain('rtext=~a~b&amp;rtt=auto')
  })
})
