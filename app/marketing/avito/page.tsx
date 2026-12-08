import Link from 'next/link'
import { createServiceClient } from '@/lib/supabase-service'
import { conversion, deltaPct, fillDays, inquiryOutcomes, shiftDay, sumStats, todayMoscow } from '@/lib/avito/stats'
import { getRole, isOwnerRole } from '@/lib/getRole'
import { MarketingTabs, requireMarketing } from '../MarketingTabs'
import { DailyChart } from './DailyChart'

export const dynamic = 'force-dynamic'

const SPANS = [7, 30, 90] as const
const rub = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`
type Row = { item_id: number; date: string; uniq_views: number; uniq_contacts: number; uniq_favorites: number }
type Item = { item_id: number; title: string | null; status: string | null; price: number | null; url: string | null }

function Delta({ cur, prev }: { cur: number; prev: number }) {
  const d = deltaPct(cur, prev)
  if (d === null) return <span className="text-[#9a9a95]">прошлый период: {prev}</span>
  const tone = d > 0 ? 'text-emerald-700' : d < 0 ? 'text-red-700' : 'text-[#9a9a95]'
  return <span className={tone}>{d > 0 ? '+' : ''}{d}% к прошлому периоду ({prev})</span>
}

function Card({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-[#e4e4e0] bg-white p-4">
      <div className="text-sm text-[#9a9a95]">{label}</div>
      <div className="mt-1 text-2xl font-semibold text-[#111110]">{value}</div>
      <div className="mt-1 text-xs">{children}</div>
    </div>
  )
}

export default async function AvitoStatsPage({ searchParams }: { searchParams: Promise<{ d?: string }> }) {
  await requireMarketing()
  // Суммы заказов — только владельцу: SEO видит, сколько заказов дало объявление, но не деньги.
  const showMoney = isOwnerRole(await getRole())
  const sp = await searchParams
  const span = SPANS.find(s => String(s) === sp.d) ?? 30

  const today = todayMoscow()
  const from = shiftDay(today, -(span - 1))
  const prevFrom = shiftDay(from, -span)
  const prevTo = shiftDay(from, -1)

  const svc = createServiceClient()
  const [{ data: cur }, { data: prev }, { data: items }, { data: inqs }] = await Promise.all([
    svc.from('avito_item_stats').select('item_id, date, uniq_views, uniq_contacts, uniq_favorites')
      .eq('account', 'glasmen').gte('date', from).lte('date', today),
    svc.from('avito_item_stats').select('item_id, date, uniq_views, uniq_contacts, uniq_favorites')
      .eq('account', 'glasmen').gte('date', prevFrom).lte('date', prevTo),
    svc.from('avito_items').select('item_id, title, status, price, url').eq('account', 'glasmen'),
    svc.from('b2b_inquiries').select('avito_item_id, b2b_order_id')
      .not('avito_item_id', 'is', null).gte('created_at', `${from}T00:00:00+03:00`),
  ])
  const inqRows = (inqs ?? []) as { avito_item_id: number | string | null; b2b_order_id: number | null }[]
  const orderIds = [...new Set(inqRows.map(i => i.b2b_order_id).filter((x): x is number => x != null))]
  const { data: orders } = orderIds.length
    ? await svc.from('b2b_orders').select('id, total_after_discount').in('id', orderIds)
    : { data: [] }
  const outcomes = inquiryOutcomes(inqRows, (orders ?? []) as { id: number; total_after_discount: number | null }[])
  const outTotal = [...outcomes.values()].reduce((a, o) => ({ inquiries: a.inquiries + o.inquiries, orders: a.orders + o.orders, amount: a.amount + o.amount }), { inquiries: 0, orders: 0, amount: 0 })

  const rows = (cur ?? []) as Row[]
  const prevRows = (prev ?? []) as Row[]
  const list = (items ?? []) as Item[]
  const active = list.filter(i => i.status === 'active').length

  const totals = sumStats(rows)
  const prevTotals = sumStats(prevRows)
  const conv = conversion(totals)
  const prevConv = conversion(prevTotals)
  const days = fillDays(rows.reduce<{ date: string; uniq_views: number; uniq_contacts: number }[]>((acc, r) => {
    const f = acc.find(x => x.date === r.date)
    if (f) { f.uniq_views += r.uniq_views; f.uniq_contacts += r.uniq_contacts }
    else acc.push({ date: r.date, uniq_views: r.uniq_views, uniq_contacts: r.uniq_contacts })
    return acc
  }, []), from, today)

  // По объявлениям: считаем только те, по которым за период что-то было. Карточка без
  // единого показа в таблице — строка «0 0 0», которая ничего не говорит и прячет живые.
  const byItem = new Map<number, { views: number; contacts: number; favorites: number }>()
  // Объявление с заявкой за период, но без показов (снято, сбор не дошёл) — тоже строка.
  for (const id of outcomes.keys()) byItem.set(id, { views: 0, contacts: 0, favorites: 0 })
  for (const r of rows) {
    const a = byItem.get(r.item_id) ?? { views: 0, contacts: 0, favorites: 0 }
    byItem.set(r.item_id, {
      views: a.views + r.uniq_views,
      contacts: a.contacts + r.uniq_contacts,
      favorites: a.favorites + r.uniq_favorites,
    })
  }
  const table = [...byItem.entries()]
    .map(([id, t]) => ({ id, ...t, out: outcomes.get(id) ?? null, item: list.find(i => Number(i.item_id) === id) ?? null }))
    .sort((a, b) => b.views - a.views)

  const empty = !rows.length

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <MarketingTabs active="/marketing/avito" sub="Кабинет GLASMEN: показы, обращения и конверсия по объявлениям" />

      <nav className="mb-5 flex gap-1 text-sm">
        {SPANS.map(s => (
          <Link
            key={s}
            href={`/marketing/avito?d=${s}`}
            className={`rounded-md px-3 py-1.5 ${s === span ? 'bg-[#111110] text-white' : 'border border-[#e4e4e0] text-[#111110] hover:bg-[#f5f5f3]'}`}
          >
            {s} дней
          </Link>
        ))}
      </nav>

      {empty ? (
        <p className="rounded-lg border border-[#e4e4e0] bg-white p-6 text-sm text-[#9a9a95]">
          Данных за период нет. Сбор идёт раз в сутки в 8:00; первые цифры появятся после
          ближайшего прогона <code className="text-[#111110]">/api/cron/avito-stats</code>.
        </p>
      ) : (
        <>
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card label="Показы" value={String(totals.views)}>
              <Delta cur={totals.views} prev={prevTotals.views} />
            </Card>
            <Card label="Обращения" value={String(totals.contacts)}>
              <Delta cur={totals.contacts} prev={prevTotals.contacts} />
            </Card>
            <Card label="Конверсия" value={conv === null ? '—' : `${conv} %`}>
              <span className="text-[#9a9a95]">
                {prevConv === null ? 'сравнить не с чем' : `было ${prevConv} %`}
              </span>
            </Card>
            <Card label="В избранном" value={String(totals.favorites)}>
              <Delta cur={totals.favorites} prev={prevTotals.favorites} />
            </Card>
          </section>

          <p className="mt-3 text-sm text-[#111110]">
            Заявок с Авито за период — {outTotal.inquiries}, из них заказ — {outTotal.orders}
            {showMoney && outTotal.orders > 0 && <> на {rub(outTotal.amount)}</>}.
            {outTotal.inquiries > 0 && outTotal.orders === 0 && (
              <span className="text-[#9a9a95]"> Заказ считается, когда в «Заявках» его привязали кнопкой «Заказ».</span>
            )}
          </p>

          <p className="mt-1 text-sm text-[#9a9a95]">
            Объявлений в кабинете {list.length}, из них активных{' '}
            <span className={active <= 1 ? 'font-medium text-red-700' : 'text-[#111110]'}>{active}</span>.
            {active <= 1 && ' Показы упираются в одну карточку — публикация новых даёт трафик без оплаты продвижения.'}
          </p>

          <section className="mt-6 rounded-lg border border-[#e4e4e0] bg-white p-4">
            <DailyChart days={days} />
          </section>

          <section className="mt-6 overflow-x-auto rounded-lg border border-[#e4e4e0] bg-white">
            <table className="w-full text-sm">
              <thead className="border-b border-[#e4e4e0] text-left text-[#9a9a95]">
                <tr>
                  <th className="px-4 py-2 font-normal">Объявление</th>
                  <th className="px-4 py-2 text-right font-normal">Показы</th>
                  <th className="px-4 py-2 text-right font-normal">Обращения</th>
                  <th className="px-4 py-2 text-right font-normal">Конверсия</th>
                  <th className="px-4 py-2 text-right font-normal">В избранном</th>
                  <th className="px-4 py-2 text-right font-normal">Заявки</th>
                  <th className="px-4 py-2 text-right font-normal">Заказы</th>
                  {showMoney && <th className="px-4 py-2 text-right font-normal">Сумма заказов</th>}
                </tr>
              </thead>
              <tbody>
                {table.map(r => {
                  const c = conversion({ views: r.views, contacts: r.contacts, favorites: r.favorites })
                  return (
                    <tr key={r.id} className="border-b border-[#e4e4e0] last:border-0">
                      <td className="px-4 py-2">
                        {r.item?.url
                          ? <a href={r.item.url} target="_blank" rel="noopener noreferrer" className="text-[#111110] underline underline-offset-2">{r.item.title ?? r.id}</a>
                          : <span className="text-[#111110]">{r.item?.title ?? r.id}</span>}
                        {r.item?.status && r.item.status !== 'active' && (
                          <span className="ml-2 text-xs text-[#9a9a95]">снято</span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">{r.views}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{r.contacts}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{c === null ? '—' : `${c} %`}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{r.favorites}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{r.out?.inquiries ?? 0}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{r.out?.orders ?? 0}</td>
                      {showMoney && <td className="px-4 py-2 text-right tabular-nums">{r.out?.orders ? rub(r.out.amount) : '—'}</td>}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </section>

          <p className="mt-4 text-xs text-[#9a9a95]">
            Обращение у Авито — человек, который нажал «Написать» или открыл телефон. Это
            не то же, что заявка в приложении: заявку заводит только написанный текст,
            поэтому обращений здесь всегда немного больше.
          </p>
        </>
      )}
    </main>
  )
}
