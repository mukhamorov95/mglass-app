import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase-service'
import { withCronRun } from '@/lib/cronRuns'
import { isGlasmenApiConfigured } from '@/lib/avito/glasmen'
import { fetchItemStats, listItems, shiftDay, todayMoscow } from '@/lib/avito/stats'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// Ежедневный сбор статистики объявлений Авито в свою базу. Только чтение кабинета;
// продвижение не покупается и ставки не меняются — это деньги владельца.
//
// Берём окно назад, а не один вчерашний день: Авито доуточняет цифры задним числом
// (уникальность считается по людям, а человек возвращается на второй день). Перезапись
// одних и тех же дней дешевле, чем навсегда сохранённая заниженная цифра.
const WINDOW_DAYS = 14

// Какие объявления считать. Снятые тоже: их прошлые дни уже в базе и должны уточняться,
// а главное — по ним видно, сколько трафика ушло вместе со снятой карточкой.
const STATUSES = ['active', 'old'] as const

export async function GET(req: NextRequest) {
  return withCronRun('avito-stats', req, async () => {
    const secret = process.env.CRON_SECRET
    if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 })
    }
    if (!isGlasmenApiConfigured()) {
      return NextResponse.json({ ok: true, configured: false, hint: 'нет ключей GLASMEN' })
    }

    const svc = createServiceClient()
    const to = todayMoscow()
    const from = shiftDay(to, -WINDOW_DAYS)

    const items = (await Promise.all(STATUSES.map(s => listItems(s)))).flat()
    if (!items.length) return NextResponse.json({ ok: true, items: 0, days: 0 })

    const { error: itemsErr } = await svc.from('avito_items').upsert(
      items.map(i => ({
        account: 'glasmen',
        item_id: i.itemId,
        title: i.title,
        status: i.status,
        price: i.price,
        url: i.url,
        category: i.category,
        seen_at: new Date().toISOString(),
      })),
      { onConflict: 'account,item_id' },
    )
    if (itemsErr) return NextResponse.json({ ok: false, error: `объявления: ${itemsErr.message}` }, { status: 200 })

    // Статистику спрашиваем только по тем, что были активны хоть когда-то за окно:
    // снятое полгода назад объявление даёт пустой ответ и тратит запрос. Авито само
    // вернёт только дни с событиями, поэтому спрашиваем по всем и отбрасываем пустоту.
    const stats = await fetchItemStats(items.map(i => i.itemId), from, to)
    if (!stats.length) return NextResponse.json({ ok: true, items: items.length, days: 0 })

    const { error: statsErr } = await svc.from('avito_item_stats').upsert(
      stats.map(s => ({
        account: 'glasmen',
        item_id: s.itemId,
        date: s.date,
        uniq_views: s.uniqViews,
        uniq_contacts: s.uniqContacts,
        uniq_favorites: s.uniqFavorites,
        updated_at: new Date().toISOString(),
      })),
      { onConflict: 'account,item_id,date' },
    )
    if (statsErr) return NextResponse.json({ ok: false, error: `статистика: ${statsErr.message}` }, { status: 200 })

    return NextResponse.json({
      ok: true,
      items: items.length,
      active: items.filter(i => i.status === 'active').length,
      days: stats.length,
      from,
      to,
    })
  })
}
