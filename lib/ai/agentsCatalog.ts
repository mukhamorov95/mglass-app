// Справочник ИИ-агентов и автоматизаций для экранов «Командный центр ИИ» (/admin/agents и лаборатория).
// Расписание и полномочия выписаны из кода app/api/cron/agent-*/route.ts и vercel.json, а не из
// agent_settings.description: там устаревшие тексты («каждые 6 часов» у агента, который ходит раз в день).

import { AGENTS } from '@/lib/agents/registry'

export type Cron = { job: string; last_started_at: string | null; last_ok_at: string | null; last_error: string | null; last_error_at: string | null; last_ms: number | null }

// Кто что делает — из реестра lib/agents/registry.ts (единственный список агентов).
// Здесь только пересказ для лаборатории дизайна; свой текст не заводить.
const mskTime = (cron: string): string | null => {
  const [m, h, , , dow] = cron.split(' ')
  if (!/^\d+$/.test(m) || !/^\d+$/.test(h)) return null
  const t = `${String((Number(h) + 3) % 24).padStart(2, '0')}:${m.padStart(2, '0')}`
  return dow === '*' ? t : `${t} (${dow === '1-5' ? 'пн–пт' : dow === '1-6' ? 'пн–сб' : dow})`
}
export const ROLE: Record<string, { role: string; when: string; reads: string[]; does: string; never: string }> = Object.fromEntries(
  AGENTS.filter(a => a.kind === 'background').map(a => [a.key, {
    role: a.name,
    when: a.crons?.length ? `ежедневно ${a.crons.map(mskTime).filter(Boolean).join(', ')}` : 'по вызову',
    reads: [a.formula.tools],
    does: a.role,
    never: a.writesOutside ? 'пишет наружу только по правилам владельца' : 'наружу не пишет, данные не меняет без одобрения',
  }]),
)
export const JOB: Record<string, string> = {
  'crm-assign': 'Распределение клиентов', 'crm-amo-link': 'Сверка клиентов с amo', 'crm-project': 'Проекция CRM', 'lead-distribution': 'Распределение заявок (тень)',
  'pbx-calls-sync': 'Звонки из АТС', 'avito-glasmen-sync': 'Авито GLASMEN', 'avito-stats': 'Статистика Авито', 'margin-book-sync': 'Книга маржи',
  'manager-stats-sync': 'Статистика менеджеров', 'sales-sheet-sync': 'Таблица продаж', 'money-integrity': 'Проверка денег', 'gcal-installations': 'Монтажи из календаря',
  'morning-briefing': 'Утренняя сводка', 'payments-reconcile': 'Сверка оплат', backup: 'Резервная копия', 'live-health': 'Здоровье интеграций',
  'sales-ledger-check': 'Проверка книги продаж', 'ai-recommendations': 'ИИ-рекомендации', 'process-queue': 'Очередь задач',
}
export const HEADS = [
  { n: 'ИИ — руководитель продаж', kpi: ['скорость ответа', 'конверсия по зонам', 'сделки без шага'], may: ['читать воронку и переписку', 'предлагать шаг менеджеру'], ask: ['писать клиенту', 'менять этап'] },
  { n: 'ИИ — финансовый директор', kpi: ['ДДС к плану', 'маржа по заказам', 'дебиторка'], may: ['читать раздел CFO'], ask: ['любые платежи', 'правки книги'] },
  { n: 'ИИ — руководитель производства', kpi: ['загрузка цеха', 'сроки', 'брак и переделки'], may: ['читать заказы и этапы цеха'], ask: ['менять сроки', 'двигать этапы'] },
  { n: 'ИИ — руководитель реализации', kpi: ['монтажи в срок', 'отгрузки', 'рекламации'], may: ['читать монтажи и отгрузки'], ask: ['переносить выезды', 'писать клиенту'] },
]

export const DAY = 86_400_000
export const ago = (iso: string | null, now: number) => {
  if (!iso) return 'никогда'
  const m = Math.round((now - Date.parse(iso)) / 60_000)
  if (m < 60) return `${m} мин назад`
  if (m < 1440) return `${Math.round(m / 60)} ч назад`
  return `${Math.round(m / 1440)} дн. назад`
}
export function cronState(c: Cron, now: number): 'error' | 'stale' | 'ok' {
  const ok = c.last_ok_at ? Date.parse(c.last_ok_at) : 0
  const er = c.last_error_at ? Date.parse(c.last_error_at) : 0
  if (er > ok) return 'error'
  if (!c.last_started_at || now - Date.parse(c.last_started_at) > 2 * DAY) return 'stale'
  return 'ok'
}
