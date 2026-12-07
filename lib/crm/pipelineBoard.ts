// Р1 розничной CRM: воронка «Продажи» как в amo — этапы слева направо, карточки сделок.
// Чистая часть: из сырых ответов amo (только GET) собирает колонки и фильтрует карточки.
// Пока менеджеры работают в amo, правда о сделке там; экран — витрина для владельца.

import { stageZone, type Zone } from '@/lib/salesZones'

export type AmoBoardLead = {
  id: number
  name: string
  price: number | null
  responsible_user_id: number
  pipeline_id: number
  status_id: number
  created_at: number
  updated_at: number
  closed_at: number | null
  closest_task_at: number | null
  loss_reason_id?: number | null
  custom_fields_values?: { field_name?: string; values?: { value?: unknown }[] }[] | null
  _embedded?: { tags?: { name: string }[]; contacts?: { id: number; is_main?: boolean }[] }
}

export type BoardContact = { id: number; name: string; phones: string[] }

export type TaskState = 'none' | 'late' | 'today' | 'future'

export type BoardCard = {
  id: number
  // 'amo' — сделка amo (только чтение, ссылка в amo); 'app' — заведена в приложении.
  origin: 'amo' | 'app'
  stageId: number
  name: string
  contact: string | null
  phones: string[]
  price: number | null
  tags: string[]
  source: string | null
  product: string | null
  orderNo: string | null
  responsibleId: number
  responsibleUuid?: string | null
  responsible: string | null
  createdAt: string
  updatedAt: string
  closedAt: string | null
  taskState: TaskState
  taskAt: string | null
  // Текст следующего шага (сделки приложения; у amo — только время задачи).
  nextTitle?: string | null
  lossReason: string | null
  url: string
}

export type BoardColumn = {
  id: number
  name: string
  zone: Zone | null
  kind: 'open' | 'won' | 'lost'
  cards: BoardCard[]
}

// 142 — «Успешно реализовано», 143 — «Закрыто и не реализовано»: системные этапы amo во всех воронках.
export const WON = 142
export const LOST = 143
// «Неразобранное» — служебный вход amo; колонка показывается, только если в ней что-то лежит.
const UNSORTED_RE = /неразобран/i

const MSK_OFFSET_MS = 3 * 3600_000

function mskDay(ms: number): string {
  return new Date(ms + MSK_OFFSET_MS).toISOString().slice(0, 10)
}

export function taskState(closestTaskAt: number | null, now: number): TaskState {
  if (!closestTaskAt) return 'none'
  const at = closestTaskAt * 1000
  if (at < now) return 'late'
  return mskDay(at) === mskDay(now) ? 'today' : 'future'
}

function field(l: AmoBoardLead, name: string): string | null {
  const f = (l.custom_fields_values ?? []).find(x => x.field_name === name)
  const v = f?.values?.map(x => (x.value == null ? '' : String(x.value).trim())).filter(Boolean).join(', ')
  return v ? v : null
}

export function toCard(
  l: AmoBoardLead,
  contacts: Map<number, BoardContact>,
  names: Map<number, string>,
  lossReasons: Map<number, string>,
  domain: string,
  now: number,
): BoardCard {
  const cs = l._embedded?.contacts ?? []
  const main = cs.find(c => c.is_main) ?? cs[0]
  const c = main ? contacts.get(main.id) : undefined
  return {
    id: l.id,
    origin: 'amo',
    stageId: l.status_id,
    name: l.name || `Сделка #${l.id}`,
    contact: c?.name ?? null,
    phones: c?.phones ?? [],
    price: l.price && l.price > 0 ? l.price : null,
    tags: (l._embedded?.tags ?? []).map(t => t.name),
    source: field(l, 'ИСТОЧНИК СДЕЛКИ'),
    product: field(l, 'Тип изделия'),
    orderNo: field(l, 'Номер заказа'),
    responsibleId: l.responsible_user_id,
    responsible: names.get(l.responsible_user_id) ?? null,
    createdAt: new Date(l.created_at * 1000).toISOString(),
    updatedAt: new Date(l.updated_at * 1000).toISOString(),
    closedAt: l.closed_at ? new Date(l.closed_at * 1000).toISOString() : null,
    taskState: l.status_id === WON || l.status_id === LOST ? 'future' : taskState(l.closest_task_at, now),
    taskAt: l.closest_task_at ? new Date(l.closest_task_at * 1000).toISOString() : null,
    lossReason: l.loss_reason_id ? lossReasons.get(l.loss_reason_id) ?? null : null,
    url: `https://${domain}/leads/detail/${l.id}`,
  }
}

/** Колонки в порядке этапов amo; внутри колонки — свежие сверху, как в amo. */
export function buildColumns(
  statuses: { id: number; name: string; sort: number }[],
  cards: BoardCard[],
): BoardColumn[] {
  const byStage = new Map<number, BoardCard[]>()
  for (const c of cards) {
    const list = byStage.get(c.stageId) ?? []
    list.push(c)
    byStage.set(c.stageId, list)
  }
  return [...statuses]
    .sort((a, b) => a.sort - b.sort)
    .filter(s => !(UNSORTED_RE.test(s.name) && !(byStage.get(s.id)?.length)))
    .map(s => {
      const kind: BoardColumn['kind'] = s.id === WON ? 'won' : s.id === LOST ? 'lost' : 'open'
      const list = (byStage.get(s.id) ?? []).sort((a, b) =>
        kind === 'open' ? Date.parse(b.createdAt) - Date.parse(a.createdAt) : Date.parse(b.closedAt ?? b.updatedAt) - Date.parse(a.closedAt ?? a.updatedAt))
      return { id: s.id, name: s.name, zone: kind === 'open' ? stageZone(s.name) : null, kind, cards: list }
    })
}

export type BoardFilter = {
  q?: string
  stageIds?: number[]
  // По имени: одно имя у человека и в amo (через users.amo_user_id), и в приложении.
  responsibles?: string[]
  tags?: string[]
  sources?: string[]
  products?: string[]
  priceFrom?: number | null
  priceTo?: number | null
  createdDays?: number | null
  task?: 'any' | 'none' | 'late' | 'today'
  noBudget?: boolean
}

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е')

export function matchCard(c: BoardCard, f: BoardFilter, now: number): boolean {
  if (f.stageIds?.length && !f.stageIds.includes(c.stageId)) return false
  if (f.responsibles?.length && !(c.responsible && f.responsibles.includes(c.responsible))) return false
  if (f.tags?.length && !c.tags.some(t => f.tags!.some(x => norm(x) === norm(t)))) return false
  if (f.sources?.length && !(c.source && f.sources.includes(c.source))) return false
  if (f.products?.length && !(c.product && f.products.some(p => c.product!.split(', ').includes(p)))) return false
  if (f.priceFrom != null && (c.price ?? 0) < f.priceFrom) return false
  if (f.priceTo != null && (c.price ?? 0) > f.priceTo) return false
  if (f.noBudget && c.price) return false
  if (f.createdDays != null && Date.parse(c.createdAt) < now - f.createdDays * 86_400_000) return false
  if (f.task && f.task !== 'any' && c.taskState !== f.task) return false
  const q = f.q?.trim()
  if (q) {
    const digits = q.replace(/\D/g, '')
    if (digits.length >= 4 && c.phones.some(p => p.includes(digits))) return true
    const hay = norm([c.name, c.contact, c.orderNo, c.product, c.source, c.responsible, ...c.tags, String(c.id)].filter(Boolean).join(' '))
    if (!norm(q).split(/\s+/).every(w => hay.includes(w))) return false
  }
  return true
}

/** Сумма бюджетов колонки: так amo пишет её в шапке этапа. */
export function columnTotal(cards: BoardCard[]): number {
  return cards.reduce((s, c) => s + (c.price ?? 0), 0)
}

export function phoneDigits(raw: unknown): string | null {
  const d = String(raw ?? '').replace(/\D/g, '')
  return d.length >= 10 ? d.slice(-10) : null
}
