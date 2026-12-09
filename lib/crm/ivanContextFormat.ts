import type { AmoDeal } from '@/lib/crm/amoLink'

// Текст «клиент и его сделки» для Ивана — чистая функция, без сети (тестируется отдельно).
export type AppDealLite = { title: string | null; product: string | null; stage: string | null; address: string | null; lost_at: string | null; won_at: string | null; archived_at: string | null }

function amoState(d: AmoDeal): string {
  if (d.won) return 'реализована'
  if (d.closed) return 'закрыта без продажи'
  return 'открыта'
}

// Текст для Ивана: только то, что помогает ответить. Без сумм — цену Иван не называет.
export function formatClientContext(app: AppDealLite[], amo: AmoDeal[], amoError: string | null): string {
  const lines: string[] = []
  const openApp = app.filter(d => !d.archived_at && !d.lost_at)
  for (const d of openApp.slice(0, 3)) {
    lines.push(`- Сделка в приложении: ${[d.title, d.product].filter(Boolean).join(' · ') || 'без названия'}; этап «${d.stage ?? '—'}»${d.won_at ? ' (оплачено)' : ''}${d.address ? `; адрес объекта: ${d.address}` : ''}`)
  }
  const sorted = [...amo].sort((a, b) => Number(a.closed) - Number(b.closed) || b.updatedAt.localeCompare(a.updatedAt))
  for (const d of sorted.slice(0, 4)) {
    lines.push(`- Сделка amoCRM «${d.name}»: воронка «${d.pipeline}», этап «${d.stage}», ${amoState(d)}${d.responsible ? `; ответственный — ${d.responsible}` : ''}`)
  }
  if (amoError) lines.push('- Сделки amoCRM не загрузились — считай, что клиент может быть в работе, и не квалифицируй его заново.')
  if (!lines.length) return 'Сделок нет — это новое обращение.'
  return lines.join('\n')
}

