// Справочник ИИ-агентов и автоматизаций для экранов «Командный центр ИИ» (/admin/agents и лаборатория).
// Расписание и полномочия выписаны из кода app/api/cron/agent-*/route.ts и vercel.json, а не из
// agent_settings.description: там устаревшие тексты («каждые 6 часов» у агента, который ходит раз в день).

export type Cron = { job: string; last_started_at: string | null; last_ok_at: string | null; last_error: string | null; last_error_at: string | null; last_ms: number | null }

// Время — МСК.
export const ROLE: Record<string, { role: string; when: string; reads: string[]; does: string; never: string }> = {
  analyst: { role: 'Аналитик B2B', when: 'ежедневно 11:00', reads: ['просчёты', 'заказы'], does: 'присылает сводку в Telegram', never: 'данные не меняет' },
  catalog: { role: 'Наполнитель каталога', when: 'ежедневно 11:30', reads: ['прайс стекла', 'материалы', 'услуги'], does: 'предлагает позиции', never: 'в каталог — только после вашего одобрения' },
  production: { role: 'Наблюдатель цеха', when: 'ежедневно 10:00', reads: ['заказы'], does: 'присылает сводку в Telegram', never: 'данные не меняет' },
  ceo: { role: 'Сводка руководителя', when: 'ежедневно 11:00', reads: ['просчёты', 'заказы', 'задачи цеха', 'журнал агентов'], does: 'присылает сводку в Telegram', never: 'данные не меняет' },
  revenue: { role: 'Догонялка', when: 'ежедневно 12:00', reads: ['настройки'], does: 'готовит черновики напоминаний', never: 'клиентам не пишет — отправляет менеджер' },
}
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
