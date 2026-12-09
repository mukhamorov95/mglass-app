// У5: человек ушёл в банк за файлом, вернулся — и попал туда же, где был.
// Чистые правила отдельно от хранилища: что помним, а что нет, важнее того, куда пишем.
//
// Вкладку и юнит помним надолго (localStorage) — это рабочее место человека.
// Месяц — только на время окна (sessionStorage): иначе 1 января кабинет откроется
// на декабре, и человек будет вводить операции в закрытый месяц, не заметив этого.

import { ACCOUNTING_TABS, type AccountingTab } from './sections'

export type Unit = 'ip' | 'ooo'

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

/** Чужое или испорченное значение игнорируем молча: пустой экран хуже забытой вкладки. */
export function safeTab(v: unknown, fallback: AccountingTab = 'queue'): AccountingTab {
  return (ACCOUNTING_TABS as readonly string[]).includes(String(v)) ? (v as AccountingTab) : fallback
}

export const safeUnit = (v: unknown, fallback: Unit = 'ip'): Unit =>
  v === 'ip' || v === 'ooo' ? v : fallback

/**
 * Месяц берём из памяти, только если он не позже текущего и не старше года:
 * старый месяц в шапке читается как «вот что сейчас», а это неправда.
 */
export function safeMonth(v: unknown, today: string): string {
  const s = String(v ?? '')
  if (!MONTH.test(s) || !MONTH.test(today)) return today
  if (s > today) return today
  const [ty, tm] = today.split('-').map(Number)
  const [vy, vm] = s.split('-').map(Number)
  if ((ty * 12 + tm) - (vy * 12 + vm) > 12) return today
  return s
}

export const MEM_KEYS = { tab: 'acc_tab', unit: 'acc_unit', month: 'acc_month' } as const
