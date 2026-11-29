import type { SupabaseClient } from '@supabase/supabase-js'
import { reader, type Reference } from '@/lib/economics/engine/reference'
import { resourceRates } from '@/lib/economics/engine/rates'
import type { TechProfile } from '@/lib/economics/engine/technology'
import { quoteOrder, type OrderRow } from '@/lib/economics/orderQuote'
import { mdRate, type MdRate } from '@/lib/economics/mdRate'

// Живёт в lib/lab, а не в lib/economics: модулям экономики запрещён путь к базе (инвариант
// теневого режима, __tests__/economics/shadow.test.ts). Чистая формула ставки — в
// lib/economics/mdRate.ts, здесь только знаменатель из настоящих заказов.
// Знаменатель ставки считается по настоящим заказам периода: сколько нормированных часов они
// забрали. Расчёт идёт тем же движком, что и карточка заказа, поэтому второго определения
// «проданного часа» не появляется.

export type MdRateWithBasis = MdRate & {
  orders: number
  days: number
  from: string
  skipped: number        // заказов без позиций или без норм — в знаменатель не вошли
  concentration: { orders: number; share: number } | null   // доля самых тяжёлых заказов в знаменателе
}

const TTL_MS = 5 * 60_000
const cache = new Map<string, { at: number; value: MdRateWithBasis }>()

export async function currentMdRate(args: {
  svc: SupabaseClient
  tech: Reference
  finance: Reference | null
  profile?: TechProfile
  profit: number
  days?: number
}): Promise<MdRateWithBasis> {
  const { svc, tech, finance } = args
  const profile: TechProfile = args.profile ?? 'detailed'
  const days = args.days ?? 30
  const from = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
  const key = [profile, days, args.profit, tech.version, finance?.version ?? 'none'].join('|')
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value

  // Фильтр как в контрольном наборе отчёта (lib/economics/controlSet.ts): запущенные и неархивные.
  // Иначе в знаменатель попадут заказы, которых в производстве не было, и ставка выйдет ниже.
  const { data, error } = await svc.from('b2b_orders')
    .select('id, custom_number, total_after_discount, total_sale_inc_vat, items, notes, launched_at')
    .gte('launched_at', from)
    .is('archived_at', null)
    .limit(1000)
  if (error) {
    // Ошибка чтения — не ноль часов: без знаменателя ставки нет, и так и написано.
    return { ...mdRate({ monthCost: { lo: 0, hi: 0 }, soldHours: { lo: 0, hi: 0 }, profit: args.profit }),
      orders: 0, days, from, skipped: 0, concentration: null, why: `заказы периода не прочитались: ${error.message}` }
  }

  const rows = (data ?? []) as (OrderRow & { launched_at?: string | null })[]
  let lo = 0, hi = 0, counted = 0, skipped = 0
  const each: number[] = []
  for (const o of rows) {
    // finance не передаётся: нужны только минуты, деньги здесь не считаются.
    const q = quoteOrder({ order: o, tech, finance: null, profile })
    const h = Object.values(q.minutes).reduce(
      (a, m) => ({ lo: a.lo + (m?.labour.lo ?? 0), hi: a.hi + (m?.labour.hi ?? 0) }), { lo: 0, hi: 0 })
    if (h.hi <= 0) { skipped++; continue }
    lo += h.lo / 60
    hi += h.hi / 60
    each.push(h.hi / 60)
    counted++
  }
  // Знаменатель бывает собран из нескольких крупных заказов: на 29.11.2026 два самых тяжёлых
  // давали 41 % часов окна. Пока это видно на экране, ставку не читают как устойчивую среднюю.
  each.sort((a, b) => b - a)
  const topTwo = each.slice(0, 2).reduce((s, x) => s + x, 0)
  const concentration = hi > 0 ? { orders: Math.min(2, each.length), share: topTwo / hi } : null

  const monthCost = finance
    ? resourceRates(reader(tech, finance), { area: 'current', leases: 'active' }).total
    : { lo: 0, hi: 0 }
  const value: MdRateWithBasis = {
    ...mdRate({ monthCost, soldHours: { lo, hi }, profit: args.profit }),
    orders: counted, days, from, skipped, concentration,
  }
  cache.set(key, { at: Date.now(), value })
  return value
}
