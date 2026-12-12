import { isOwnRetail, orderAmount } from '@/lib/liveOrders'
import { mskDayStart } from './status'

export type Entry = {
  id: number
  custom_number: string | null
  client_name: string | null
  launched_at: string
  total_after_discount: number | null
  total_sale_inc_vat: number | null
  notes: unknown
}

function day(value: unknown) {
  if (typeof value !== 'string') return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const t = Date.parse(value)
  return Number.isFinite(t) ? new Date(t + 10800000).toISOString().slice(0, 10) : ''
}

export function weekly(rows: Entry[], now: Date) {
  const end = mskDayStart(now).getTime()
  const date = (ago: number) => day(new Date(end - ago * 86400000).toISOString())
  const [start, middle, stop] = [date(14), date(7), date(0)]
  const blank = () => ({ launches: 0, marked: 0, amount: 0 })
  const previous = blank(), current = blank()
  const period = (d: string) => d < start || d >= stop ? null : d < middle ? previous : current
  let unreadable = 0
  for (const row of rows) {
    if (isOwnRetail(row.client_name) || [row.custom_number, row.client_name].some(v => /^(тест|test)(?:$|[\s_-])/i.test(v?.trim() ?? ''))) continue
    let notes = row.notes
    if (typeof notes === 'string') {
      try { notes = JSON.parse(notes || '{}') } catch { unreadable++; notes = {} }
    }
    const n = (notes ?? {}) as { is_template?: boolean; payment_status?: string; paid_at?: string; stages?: { invoice_paid?: string } }
    if (n.is_template) continue
    const launch = period(day(row.launched_at))
    if (launch) launch.launches++
    const paid = period((n.payment_status === 'paid' && day(n.paid_at)) || day(n.stages?.invoice_paid))
    if (paid) {
      paid.marked++
      paid.amount += orderAmount(row)
    }
  }
  const action = unreadable ? 'Проверить отметки оплаты в записях с нечитаемыми примечаниями'
    : current.launches < previous.launches ? 'Проверить просчёты, которые не перешли в заказ'
    : current.marked < previous.marked ? 'Сверить отметки оплаты с поступлениями'
    : 'Снижения числа запусков и отметок оплаты нет'
  const reconcile = current.marked < previous.marked && current.launches < previous.launches ? ' Сверить отметки оплаты с банком.' : ''
  const line = (p: typeof current) => `запусков ${p.launches}, отмечено оплаченными ${p.marked} на ${p.amount.toLocaleString('ru-RU')} ₽`
  const summary = `B2B за ${middle} — ${date(1)} · ${line(current)}. Предыдущие 7 дней · ${line(previous)}. ${action}.${reconcile}`
  return { current, previous, unreadable, action, summary }
}
