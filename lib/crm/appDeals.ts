// CRM Р4а: сделка, заведённая в приложении (system_of_record = 'app'). Стоит в той же
// воронке, что сделки amo, — этапом с тем же названием. Чистая часть: проверка ввода,
// место в воронке, карточка.

import { normalizeStageName } from '@/lib/salesZones'
import { LOST, WON, type BoardCard, type TaskState } from '@/lib/crm/pipelineBoard'
import { dueState } from '@/lib/crm/dealTasks'

// Откуда пришла заявка — теги, как их ставят в amo (решение владельца 07.12: тег обязателен).
export const SOURCE_TAGS = [
  'Входящий звонок', 'Авито', 'Сайт', 'ЭнвиБокс', 'Партнёр', 'Дизайнер', 'Повторный заказ', 'Рекомендация',
] as const

export const PRODUCTS = ['Душевая', 'Зеркало', 'Перегородка', 'Ограждение', 'Стекло', 'Другое'] as const

export const WON_STAGE = 'Успешно реализовано'

export type AppDealRow = {
  id: number
  title: string | null
  client_name: string
  phone: string
  stage: string | null
  price: number | string | null
  product: string | null
  tags: string[] | null
  source: string | null
  manager_id: string | null
  created_by?: string | null
  created_at: string
  updated_at: string
  stage_changed_at: string | null
  next_contact_at: string | null
  lost_at: string | null
  lost_reason: string | null
  won_at: string | null
  // № заказа: вписан руками, иначе — номер первого договора сделки (подставляет pipelineFetch).
  order_no?: string | null
}

export type NewDealInput = {
  client_name?: unknown; phone?: unknown; title?: unknown; product?: unknown
  price?: unknown; tags?: unknown; stage?: unknown; comment?: unknown
}

export type NewDeal = {
  client_name: string; phone: string; title: string; product: string | null
  price: number | null; tags: string[]; stage: string; comment: string | null
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** Проверка формы «Новая сделка». Ошибка — текстом для человека. */
export function initialDealStage(stages: string[]) {
  return stages.find(stage => normalizeStageName(stage) === normalizeStageName("Получена новая заявка")) ?? stages[0]
}

export function parseNewDeal(b: NewDealInput, stages: string[]): { ok: true; deal: NewDeal } | { ok: false; error: string } {
  const client_name = str(b.client_name, 120)
  const phone = str(b.phone, 40)
  const digits = phone.replace(/\D/g, '')
  if (!client_name && !phone) return { ok: false, error: 'Нужно имя или телефон клиента' }
  if (phone && digits.length < 10) return { ok: false, error: 'В телефоне меньше 10 цифр' }
  const tags = Array.isArray(b.tags) ? [...new Set(b.tags.filter((t): t is string => typeof t === 'string').map(t => t.trim()).filter(Boolean))].slice(0, 6) : []
  if (!tags.some(t => (SOURCE_TAGS as readonly string[]).includes(t))) return { ok: false, error: 'Выберите, откуда пришла заявка' }
  const stage = str(b.stage, 120) || initialDealStage(stages)
  if (!stages.includes(stage)) return { ok: false, error: 'Неизвестный этап' }
  const rawPrice = typeof b.price === 'number' ? b.price : Number(String(b.price ?? '').replace(/[^\d.]/g, ''))
  const price = Number.isFinite(rawPrice) && rawPrice > 0 ? Math.round(rawPrice) : null
  if (price != null && price > 100_000_000) return { ok: false, error: 'Бюджет больше 100 млн — проверьте цифру' }
  const product = str(b.product, 60) || null
  const title = str(b.title, 160) || [product, client_name].filter(Boolean).join(' · ') || `Заявка ${phone}`
  return { ok: true, deal: { client_name, phone, title, product, price, tags, stage, comment: str(b.comment, 2000) || null } }
}

type Status = { id: number; name: string }

/** Колонка воронки для сделки приложения: проигранная, выигранная или этап с тем же названием. */
export function appStageId(row: Pick<AppDealRow, 'stage' | 'lost_at' | 'won_at'>, statuses: Status[]): number | null {
  if (row.lost_at) return LOST
  if (row.won_at) return WON
  const key = normalizeStageName(row.stage ?? '')
  return statuses.find(s => s.id !== WON && s.id !== LOST && normalizeStageName(s.name) === key)?.id ?? null
}

function mskDay(ms: number) { return new Date(ms + 3 * 3600_000).toISOString().slice(0, 10) }

/** «Следующий контакт» сделки приложения — дата без времени; просрочена, если день прошёл. */
export function appTaskState(nextContact: string | null, now: number): TaskState {
  if (!nextContact) return 'none'
  const today = mskDay(now)
  if (nextContact < today) return 'late'
  return nextContact === today ? 'today' : 'future'
}

/** next — ближайшая невыполненная задача сделки; без задач — старое поле «следующий контакт». */
export function appDealCard(
  row: AppDealRow, stageId: number, managers: Map<string, string>, now: number,
  next: { due_at: string; title: string } | null = null,
): BoardCard {
  const closed = !!(row.lost_at || row.won_at)
  const price = row.price == null ? null : Number(row.price)
  const tags = row.tags ?? []
  return {
    id: row.id,
    origin: 'app',
    stageId,
    name: row.title || row.client_name || `Сделка #${row.id}`,
    contact: row.client_name || null,
    phones: row.phone ? [row.phone.replace(/\D/g, '').slice(-10)] : [],
    price: price && price > 0 ? price : null,
    tags,
    source: tags.find(t => (SOURCE_TAGS as readonly string[]).includes(t)) ?? row.source ?? null,
    product: row.product,
    orderNo: row.order_no || null,
    responsibleId: 0,
    responsibleUuid: row.manager_id,
    responsible: row.manager_id ? managers.get(row.manager_id) ?? null : null,
    createdBy: row.created_by ? managers.get(row.created_by) ?? null : null,
    createdByUuid: row.created_by ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    closedAt: row.lost_at ?? row.won_at,
    taskState: closed ? 'future' : next ? dueState(next.due_at, now) : appTaskState(row.next_contact_at, now),
    taskAt: next?.due_at ?? (row.next_contact_at ? `${row.next_contact_at}T09:00:00+03:00` : null),
    nextTitle: next?.title ?? null,
    lossReason: row.lost_reason,
    url: `/crm/deal/${row.id}`,
  }
}

