// CRM 10.2: экран «Сегодня» — с чего менеджер начинает день. Чистая часть: из открытых
// сделок приложения и их невыполненных задач собирает три списка: просрочено, на сегодня,
// сделки без следующего шага.

import { dueState } from '@/lib/crm/dealTasks'
import type { TaskKind } from '@/lib/crm/dealTasks'

export type TodayTask = {
  id: number
  deal_id: number
  title: string
  kind: TaskKind
  due_at: string
  assignee_name: string | null
}

export type TodayDeal = {
  id: number
  title: string | null
  client_name: string
  phone: string
  stage: string | null
  price: number | null
  manager: string | null
  created_at: string
  updated_at: string
}

export type TodayItem = { deal: TodayDeal; task: TodayTask | null }

export type TodayLists = { late: TodayItem[]; today: TodayItem[]; noStep: TodayItem[] }

export function buildToday(deals: TodayDeal[], openTasks: TodayTask[], now: number): TodayLists {
  const byId = new Map(deals.map(d => [d.id, d]))
  const withTask = new Set<number>()
  const late: TodayItem[] = []
  const today: TodayItem[] = []
  for (const t of openTasks) {
    const deal = byId.get(t.deal_id)
    if (!deal) continue
    withTask.add(deal.id)
    const st = dueState(t.due_at, now)
    if (st === 'late') late.push({ deal, task: t })
    else if (st === 'today') today.push({ deal, task: t })
  }
  const byDue = (a: TodayItem, b: TodayItem) => a.task!.due_at.localeCompare(b.task!.due_at)
  late.sort(byDue)
  today.sort(byDue)
  // Без шага: сначала те, что дольше всего никто не трогал — они «засыпают» первыми.
  const noStep = deals.filter(d => !withTask.has(d.id))
    .sort((a, b) => a.updated_at.localeCompare(b.updated_at))
    .map(deal => ({ deal, task: null }))
  return { late, today, noStep }
}
