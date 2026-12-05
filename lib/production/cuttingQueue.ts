// Очередь на резку: какой заказ режут раньше.
//
// Жалоба цеха 04.12.2026: чертежи копятся стопкой, и по ней не понять, что за чем идёт.
// Наклейки этого не решают — решает порядок, напечатанный на маршрутном листе.
//
// Правило: раньше режут тот, у кого раньше срок отгрузки. Срочные идут первыми независимо
// от срока — это ручная пометка владельца, и она старше любого расчёта. При равном сроке
// порядок по номеру заказа, чтобы очередь не прыгала между открытиями страницы.
//
// Чистая логика: ни Supabase, ни React.

export type QueueOrder = {
  id: number
  /** Срок отгрузки, мс. Нет срока — в конец очереди. */
  deadlineMs: number | null
  urgent?: boolean
}

export type QueuePlace = {
  /** Место в очереди, с единицы. */
  position: number
  /** Сколько всего заказов ждёт резки. */
  total: number
}

export function sortQueue(orders: readonly QueueOrder[]): QueueOrder[] {
  const NO_DEADLINE = Number.MAX_SAFE_INTEGER
  return [...orders].sort((a, b) => {
    if (!!a.urgent !== !!b.urgent) return a.urgent ? -1 : 1
    const da = a.deadlineMs ?? NO_DEADLINE
    const db = b.deadlineMs ?? NO_DEADLINE
    return da - db || a.id - b.id
  })
}

/** Место заказа в очереди. Нет в списке — null: заказ не ждёт резки. */
export function queuePlace(orders: readonly QueueOrder[], orderId: number): QueuePlace | null {
  const sorted = sortQueue(orders)
  const idx = sorted.findIndex(o => o.id === orderId)
  if (idx < 0) return null
  return { position: idx + 1, total: sorted.length }
}

/** «№ 3 из 17 на резку» — то, что печатается на маршрутном листе. */
export function queueText(place: QueuePlace | null): string | null {
  return place ? `№ ${place.position} из ${place.total} на резку` : null
}
