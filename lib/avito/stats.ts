import { glasmenToken, glasmenUserId, isGlasmenApiConfigured } from './glasmen'

// Статистика объявлений кабинета Авито: просмотры, обращения, избранное по дням.
// Только чтение. Покупка продвижения отсюда невозможна намеренно: это трата денег
// владельца, и решение по каждой сумме — его, а не крона.
//
// «Обращение» у Авито (uniqContacts) — уникальный человек, который за день нажал «Написать»
// или показал телефон. Это не заявка в приложении: заявку заводит только реально
// написанный в чат текст (lib/avito/glasmenSync.ts). Поэтому обращений всегда чуть больше,
// и расхождение — не ошибка сбора.

export type DayStat = {
  itemId: number
  date: string            // YYYY-MM-DD
  uniqViews: number
  uniqContacts: number
  uniqFavorites: number
}

export type ItemBrief = {
  itemId: number
  title: string | null
  status: string | null
  price: number | null
  url: string | null
  category: string | null
}

export type Totals = { views: number; contacts: number; favorites: number }

/** Сумма за период. Пустой период — нули, а не «нет данных»: ноль показов тоже факт. */
export function sumStats(rows: { uniq_views: number; uniq_contacts: number; uniq_favorites: number }[]): Totals {
  return rows.reduce<Totals>((a, r) => ({
    views: a.views + r.uniq_views,
    contacts: a.contacts + r.uniq_contacts,
    favorites: a.favorites + r.uniq_favorites,
  }), { views: 0, contacts: 0, favorites: 0 })
}

/**
 * Конверсия показа в обращение, в процентах. Без просмотров конверсии не существует —
 * возвращаем null, а не ноль: «0 %» читается как «никто не пишет», хотя на деле никто
 * и не видел.
 */
export function conversion(t: Totals): number | null {
  return t.views > 0 ? Math.round((t.contacts / t.views) * 1000) / 10 : null
}

// Разрез по объявлениям показывает связь, а не взаимоисключающую атрибуцию.
// Один заказ может быть связан с несколькими объявлениями, но в общем итоге считается один раз.
// Стоимость после скидки — сумма заказа, не фактические поступления.
export type Outcome = { inquiries: number; orders: number; bookedAmount: number }
export function inquiryOutcomes(
  inquiries: { avito_item_id: number | string | null; b2b_order_id: number | null }[],
  orders: { id: number; total_after_discount: number | string | null }[],
): { byListing: Map<number, Outcome>; total: Outcome } {
  const bookedByOrder = new Map(orders.map(o => [o.id, Number(o.total_after_discount) || 0]))
  const out = new Map<number, Outcome & { seen: Set<number> }>()
  const total: Outcome = { inquiries: 0, orders: 0, bookedAmount: 0 }
  const seenInTotal = new Set<number>()
  for (const i of inquiries) {
    if (i.avito_item_id == null) continue
    const item = Number(i.avito_item_id)
    const a = out.get(item) ?? { inquiries: 0, orders: 0, bookedAmount: 0, seen: new Set<number>() }
    a.inquiries++
    total.inquiries++
    const orderId = i.b2b_order_id
    const bookedAmount = orderId == null ? undefined : bookedByOrder.get(orderId)
    if (orderId != null && bookedAmount !== undefined) {
      if (!a.seen.has(orderId)) {
        a.seen.add(orderId)
        a.orders++
        a.bookedAmount += bookedAmount
      }
      if (!seenInTotal.has(orderId)) {
        seenInTotal.add(orderId)
        total.orders++
        total.bookedAmount += bookedAmount
      }
    }
    out.set(item, a)
  }
  const byListing = new Map([...out].map(([key, { inquiries, orders, bookedAmount }]) => [key, { inquiries, orders, bookedAmount }]))
  return { byListing, total }
}

/** Изменение в процентах к прошлому периоду. База ноль — сравнивать не с чем. */
export function deltaPct(cur: number, prev: number): number | null {
  return prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null
}

/** YYYY-MM-DD со сдвигом в днях. Даты Авито — календарные, без часовых поясов. */
export function shiftDay(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Сегодня по Москве: день в кабинете закрывается по московскому времени. */
export function todayMoscow(now = new Date()): string {
  return new Date(now.getTime() + 3 * 3600_000).toISOString().slice(0, 10)
}

/**
 * Ряд по дням без пропусков: Авито не возвращает дни, в которые не было ни одного
 * события, и график из таких данных врёт — провал выглядит как отсутствие дня.
 */
export function fillDays(
  rows: { date: string; uniq_views: number; uniq_contacts: number }[],
  from: string,
  to: string,
): { date: string; views: number; contacts: number }[] {
  const by = new Map(rows.map(r => [r.date, r]))
  const out: { date: string; views: number; contacts: number }[] = []
  for (let d = from; d <= to; d = shiftDay(d, 1)) {
    const r = by.get(d)
    out.push({ date: d, views: r?.uniq_views ?? 0, contacts: r?.uniq_contacts ?? 0 })
  }
  return out
}

type RawItem = {
  id?: number
  title?: string
  status?: string
  price?: number
  url?: string
  category?: { name?: string }
}

async function api(path: string, init?: RequestInit): Promise<unknown> {
  const token = await glasmenToken()
  const res = await fetch(`https://api.avito.ru${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...init?.headers },
  })
  if (!res.ok) throw new Error(`avito ${path} ${res.status}: ${(await res.text()).slice(0, 300)}`)
  return res.json()
}

/** Объявления кабинета с указанным статусом. Авито отдаёт до 100 на страницу. */
export async function listItems(status: string, maxPages = 3): Promise<ItemBrief[]> {
  const out: ItemBrief[] = []
  for (let page = 1; page <= maxPages; page++) {
    const j = await api(`/core/v1/items?per_page=100&page=${page}&status=${status}`) as { resources?: RawItem[] }
    const res = j.resources ?? []
    for (const r of res) {
      if (typeof r.id !== 'number') continue
      out.push({
        itemId: r.id,
        title: r.title?.trim().slice(0, 200) ?? null,
        status: r.status ?? status,
        price: typeof r.price === 'number' ? r.price : null,
        url: r.url ?? null,
        category: r.category?.name?.trim().slice(0, 100) ?? null,
      })
    }
    if (res.length < 100) break
  }
  return out
}

/**
 * Статистика по объявлениям за период. Авито берёт не больше 200 объявлений за запрос,
 * поэтому список режется на части.
 */
export async function fetchItemStats(itemIds: number[], from: string, to: string): Promise<DayStat[]> {
  const userId = glasmenUserId()
  if (!isGlasmenApiConfigured() || !userId || !itemIds.length) return []
  const out: DayStat[] = []
  for (let i = 0; i < itemIds.length; i += 200) {
    const j = await api(`/stats/v1/accounts/${userId}/items`, {
      method: 'POST',
      body: JSON.stringify({
        dateFrom: from,
        dateTo: to,
        fields: ['uniqViews', 'uniqContacts', 'uniqFavorites'],
        itemIds: itemIds.slice(i, i + 200),
        periodGrouping: 'day',
      }),
    }) as { result?: { items?: { itemId: number; stats?: { date: string; uniqViews?: number; uniqContacts?: number; uniqFavorites?: number }[] }[] } }
    for (const it of j.result?.items ?? []) {
      for (const s of it.stats ?? []) {
        out.push({
          itemId: it.itemId,
          date: s.date,
          uniqViews: s.uniqViews ?? 0,
          uniqContacts: s.uniqContacts ?? 0,
          uniqFavorites: s.uniqFavorites ?? 0,
        })
      }
    }
  }
  return out
}
