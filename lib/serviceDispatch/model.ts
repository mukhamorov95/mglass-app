export const SERVICE_DISPATCH_PATH = '/production-app/shipping/service'
export const SERVICE_DISPATCH_ROLES = ['production', 'manager', 'buyer'] as const
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type DispatchItem = { name: string; quantity: number }
export type DispatchTask = {
  id: string; deal_id: number; order_no: string | null; assignee_id: string
  contact: string; address: string; items: DispatchItem[]; note: string | null; due_on: string
  status: 'open' | 'blocked' | 'done'; blocker: string | null; done_at: string | null
}

type Draft = Pick<DispatchTask, 'id' | 'deal_id' | 'assignee_id' | 'contact' | 'address' | 'items' | 'note' | 'due_on'>
const blank = (v: unknown) => typeof v === 'string' ? v.trim() : ''
export const validDispatchId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)
const validDay = (d: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false
  const ms = Date.parse(d + 'T00:00:00Z')
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === d
}

export function parseDispatchDraft(input: unknown): Draft | string {
  if (!input || typeof input !== 'object') return 'Проверьте поручение'
  const b = input as Record<string, unknown>
  const id = b.id, assignee = b.assignee_id, dealId = Number(b.deal_id)
  if (!validDispatchId(id) || !validDispatchId(assignee)) return 'Выберите исполнителя'
  if (!Number.isSafeInteger(dealId) || dealId < 1) return 'Укажите ID закрытой сделки'
  const contact = blank(b.contact), address = blank(b.address), day = blank(b.due_on), note = blank(b.note)
  if (!contact || contact.length > 200 || !address || address.length > 350) return 'Укажите контакт и адрес'
  if (!validDay(day)) return 'Укажите дату отгрузки'
  if (note.length > 500) return 'Описание не длиннее 500 символов'
  if (!Array.isArray(b.items) || b.items.length < 1 || b.items.length > 10) return 'Добавьте от 1 до 10 позиций'
  const items: DispatchItem[] = []
  for (const raw of b.items) {
    if (!raw || typeof raw !== 'object') return 'Проверьте название и количество каждой позиции'
    const item = raw as Record<string, unknown>
    const name = blank(item.name), quantity = item.quantity
    if (!name || name.length > 150 || typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1 || quantity > 10000) {
      return 'Проверьте название и количество каждой позиции'
    }
    items.push({ name, quantity })
  }
  return { id, deal_id: dealId, assignee_id: assignee, contact, address, items, note: note || null, due_on: day }
}

export function parseDispatchResult(input: unknown): { id: string; status: 'done' | 'blocked'; blocker: string | null } | string {
  if (!input || typeof input !== 'object') return 'Проверьте отметку'
  const b = input as Record<string, unknown>
  if (!validDispatchId(b.id) || (b.status !== 'done' && b.status !== 'blocked')) return 'Проверьте отметку'
  const blocker = b.status === 'blocked' ? blank(b.blocker) : null
  if (blocker !== null && (blocker.length < 3 || blocker.length > 350)) return 'Напишите, что мешает отгрузке (до 350 символов)'
  return { id: b.id, status: b.status, blocker }
}
