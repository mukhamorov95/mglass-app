import Link from 'next/link'
import { getRole, isOwnerRole } from '@/lib/getRole'
import { adCosts, buildFunnel, FUNNEL_LINES, lastDays, share, unitCost, windowDays, type Funnel } from '@/lib/marketing/funnel'
import { directAuthorizeUrl, getDirectSpendToken } from '@/lib/marketing/metrikaToken'
import { SITES } from '@/lib/marketing/sites'
import { buildWeeks, todayMoscow } from '@/lib/marketing/traffic'
import { createServiceClient } from '@/lib/supabase-service'
import { MarketingTabs, requireMarketing } from '../MarketingTabs'
import { loadDailyRows, loadNativeIntake } from './data'
import { MAX_NATIVE_INTAKE_ROWS, type NativeIntakeResult } from '@/lib/marketing/nativeIntake'
import { SnapshotForm } from './SnapshotForm'

export const dynamic = 'force-dynamic'

const PERIODS = [7, 30, 90] as const

type Snapshot = { id: number; label: string; taken_at: string; window_from: string; window_to: string; metrics: Funnel; notes: Record<string, string> | null }

const num = (x: number | null) => (x === null ? '—' : x.toLocaleString('ru-RU'))
const rub = (x: number | null) => (x === null ? '—' : `${Math.round(x).toLocaleString('ru-RU')} ₽`)
const pct = (x: number | null) => (x === null ? '—' : `${x.toLocaleString('ru-RU')} %`)
const short = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`
const span = (from: string, to: string) => `${short(from)}–${short(to)}`

function NativeIntake({ intake }: { intake: NativeIntakeResult }) {
  return (
    <section className="mt-6 rounded-xl border border-[#e4e4e0] bg-white p-4" aria-labelledby="native-intake-title">
      <h2 id="native-intake-title" className="text-lg font-semibold text-[#111110]">Заявки сайта в M‑Glass App</h2>
      <p className="mt-1 text-sm text-[#706f6b]">
        Отдельно от amoCRM, за тот же период по дате записи заявки (МСК).
        Считаем только известные коды форм и виджета этого сайта; это не рекламная атрибуция и не оплаты.
      </p>
      {intake.kind === 'ready' ? (
        <>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[#706f6b]">
                  <th scope="col" className="px-2 py-1 text-left font-normal">Канал приёма</th>
                  <th scope="col" className="px-2 py-1 text-right font-normal">Записано заявок</th>
                  <th scope="col" className="px-2 py-1 text-right font-normal">Уникальные сделки M‑Glass</th>
                  <th scope="col" className="px-2 py-1 text-right font-normal">Без привязки</th>
                  <th scope="col" className="px-2 py-1 text-right font-normal">Другие связи</th>
                </tr>
              </thead>
              <tbody>
                {[{ code: 'total', label: 'Итого по сайту', ...intake.counts.total }, ...intake.counts.routes].map(r => (
                  <tr key={r.code} className="border-t border-[#e4e4e0]">
                    <th scope="row" className="px-2 py-2 text-left font-medium">{r.label}</th>
                    <td className="px-2 py-2 text-right tabular-nums">{num(r.requests)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{num(r.nativeDeals)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{num(r.unlinked)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{num(r.otherLinks)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-[#706f6b]">
            Повторная форма — отдельная заявка, но не новая сделка. Сделка может встречаться в нескольких строках
            или на разных сайтах; в итоге этого сайта она считается один раз. «Другие связи» — привязки вне M‑Glass CRM
            или без подтверждённого типа сделки. Ноль в «Записано заявок» означает, что в этом окне по этим кодам нет записей.
          </p>
        </>
      ) : (
        <p className="mt-3 text-sm text-[#706f6b]" role="status">
          {intake.kind === 'limit' ? `Больше ${MAX_NATIVE_INTAKE_ROWS} записей. Выберите более короткий период: частичный итог скрыт.`
            : intake.kind === 'not-mapped' ? 'Для этого сайта ещё не определены коды форм и виджета.'
              : 'Данные M‑Glass App не прочитались. Отсутствие цифр не означает ноль заявок.'}
        </p>
      )}
    </section>
  )
}

export default async function FunnelPage({ searchParams }: { searchParams: Promise<{ s?: string; d?: string }> }) {
  // Роль проверена здесь: дальше чтение service-role (таблицы без политик)
  await requireMarketing()
  const isOwner = isOwnerRole(await getRole())
  const { s, d } = await searchParams
  const site = SITES.find((x) => x.slug === s) ?? SITES[0]
  const days = PERIODS.find((p) => String(p) === d) ?? 30
  const today = todayMoscow()
  const weeks = buildWeeks(today, 8)
  const period = lastDays(today, days)

  const snap = await createServiceClient()
    .from('marketing_snapshots')
    .select('id,label,taken_at,window_from,window_to,metrics,notes')
    .eq('site', site.slug)
    .order('taken_at')
  const snapshots = (snap.data ?? []) as Snapshot[]
  const base = snapshots[0]
  const compare = base ? lastDays(today, windowDays(base.window_from, base.window_to)) : null

  const loadFrom = [weeks[0].from, period.from, compare?.from ?? period.from].sort()[0]
  const [{ rows, error }, nativeIntake] = await Promise.all([
    loadDailyRows(site, loadFrom),
    loadNativeIntake(site.slug, period.from, period.to),
  ])
  const f = buildFunnel(rows, site, period.from, period.to)
  const now = compare ? buildFunnel(rows, site, compare.from, compare.to) : null
  const direct = site.directLogin ? await getDirectSpendToken() : null
  const collected = rows.some((r) => r.kind === 'site')
  const link = (p: { s?: string; d?: number }) => `/marketing/funnel?s=${p.s ?? site.slug}&d=${p.d ?? days}`

  const steps = [
    {
      title: 'Расход',
      value: f.spend === null ? 'не подключён' : rub(f.spend),
      lines: [unitCost(f.spend, f.adVisits) !== null ? `${rub(unitCost(f.spend, f.adVisits))} за визит с рекламы` : 'Директ → Метрика'],
    },
    {
      title: 'Визиты',
      value: num(f.visits),
      lines: [`поиск ${num(f.search)} · реклама ${num(f.adVisits)}`, `прямые ${num(f.directVisits)} · прочее ${num(f.otherVisits)}`],
    },
    {
      title: 'Обращения на сайте',
      value: num(f.contacts),
      lines: [
        `${pct(share(f.contacts, f.visits))} визитов (${num(f.contacts)} из ${num(f.visits)})`,
        `форма ${num(f.lead)} · телефон ${num(f.phone)} · мессенджер ${num(f.messenger)}`,
        `с рекламы ${num(f.contactsAd)}${unitCost(f.spend, f.contactsAd) !== null ? ` · ${rub(unitCost(f.spend, f.contactsAd))} за обращение` : ''}`,
      ],
    },
    {
      title: 'Заявки в amoCRM',
      value: num(f.crm),
      lines: [`с рекламы по меткам ${num(f.crmPaid)}`, unitCost(f.spend, f.crmPaid) !== null ? `${rub(unitCost(f.spend, f.crmPaid))} за заявку с рекламы` : 'цена заявки — когда будут расход и заявки с меткой'],
    },
    {
      title: 'Этапы в amoCRM',
      value: `${num(f.won)} успешно`,
      lines: [`провал ${num(f.lost)} · в работе ${num(f.open)}`, `с рекламы: замер ${num(f.paidMeasure)} · производство / успешно ${num(f.paidDeal)} · провал ${num(f.paidLost)}`, 'статус — на момент ночного сбора'],
    },
  ]

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6">
      <MarketingTabs active="/marketing/funnel" sub="Сквозная аналитика: расход → визиты → обращения на сайте → заявки и этапы в amoCRM" />

      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        {SITES.map((x) => (
          <Link key={x.slug} href={link({ s: x.slug })} className={`rounded-full border px-3 py-1 ${x.slug === site.slug ? 'border-[#111110] bg-[#111110] text-white' : 'border-[#e4e4e0] bg-white'}`}>
            {x.domain}
          </Link>
        ))}
      </div>
      <div className="mb-5 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-[#9a9a95]">Последние</span>
        {PERIODS.map((p) => (
          <Link key={p} href={link({ d: p })} className={`rounded-full border px-3 py-1 ${p === days ? 'border-[#111110] bg-[#111110] text-white' : 'border-[#e4e4e0] bg-white'}`}>
            {p} дней
          </Link>
        ))}
        <span className="text-[#9a9a95]">{span(period.from, period.to)}, по вчера включительно</span>
      </div>

      {error && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">Цифры не прочитались: {error}. Ниже — пусто, а не ноль.</div>}
      {snap.error && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">Точки не прочитались: {snap.error.message}</div>}
      {!error && !collected && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Ночной сбор по этому сайту ещё не приносил данных — нули ниже значат «не собрано».</div>
      )}
      {site.directLogin && f.spend === null && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          {direct?.token ? (
            <div>Расход Директа подключён — первые цифры появятся после ночного сбора (05:40 МСК).</div>
          ) : (
            <>
              <div className="font-medium">Расход Директа не подключён.</div>
              <div className="mt-1">
                Метрика подключена аккаунтом владельца счётчиков, а Директ заведён на логин «{site.directLogin}» — расход отдаётся только тому, кто видит кабинет.
              </div>
              {isOwner ? (
                <>
                  <div className="mt-1">Нажмите кнопку, в окне Яндекса выберите аккаунт «{site.directLogin}» и «Разрешить» — только чтение статистики.</div>
                  <a href={directAuthorizeUrl()} className="mt-2 inline-block rounded-lg bg-[#111110] px-3 py-2 text-white">Подключить расход Директа</a>
                </>
              ) : (
                <div className="mt-1">Подключает владелец кнопкой на этой вкладке.</div>
              )}
            </>
          )}
        </div>
      )}

      <p className="mb-3 text-sm text-[#706f6b]">
        В этой воронке только заявки и этапы из amoCRM. Записи M‑Glass App показаны отдельно ниже. Фактических оплат в отчёте нет.
      </p>

      <section className="grid gap-2 lg:grid-cols-5">
        {steps.map((st, i) => (
          <div key={st.title} className="relative rounded-xl border border-[#e4e4e0] bg-white p-4">
            <div className="text-xs text-[#9a9a95]">
              {i + 1}. {st.title}
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-[#111110]">{st.value}</div>
            {st.lines.map((l) => (
              <div key={l} className="mt-1 text-xs text-[#111110]/70">
                {l}
              </div>
            ))}
          </div>
        ))}
      </section>

      <NativeIntake intake={nativeIntake} />

      {site.directLogin && (
        <section className="mt-6">
          <h2 className="text-lg font-semibold text-[#111110]">Сколько стоит реклама: заявка и сделка</h2>
          <p className="mt-1 text-sm text-[#9a9a95]">
            Расход Директа за {span(period.from, period.to)} ÷ сколько пришло с рекламы. Заявки и сделки — по меткам рекламы в amoCRM, по дню создания
            заявки. Для сделок считаются текущие этапы «Производство» или «Успешно», а не факт поступления денег.
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-5">
            {adCosts(f).map((c) => (
              <div key={c.key} className="rounded-xl border border-[#e4e4e0] bg-white p-4">
                <div className="text-xs text-[#9a9a95]">за {c.label}</div>
                <div className="mt-1 text-2xl font-semibold tabular-nums text-[#111110]">{rub(c.cost)}</div>
                <div className="mt-1 text-xs text-[#111110]/70">
                  {f.spend === null ? 'расход не собран' : c.count ? `${num(c.count)} шт.` : 'пока ни одной'}
                </div>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-[#9a9a95]">
            В коротком окне часть новых заявок ещё не успевает перейти на следующие этапы. Для сравнения каналов учитывайте возраст заявок.
          </p>
        </section>
      )}

      <section className="mt-8">
        <h2 className="text-lg font-semibold text-[#111110]">Точки: как было → как стало</h2>
        {!base ? (
          <p className="mt-1 text-sm text-[#9a9a95]">Точек ещё нет. Зафиксируйте первую — с ней будет сравниваться всё дальнейшее.</p>
        ) : (
          <>
            <p className="mt-1 text-sm text-[#9a9a95]">
              Каждая точка заморожена в день снимка. «Сейчас» — то же число дней, что у первой точки, по вчера; изменение — против первой точки.
            </p>
            <div className="mt-3 overflow-x-auto rounded-xl border border-[#e4e4e0] bg-white">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-[#9a9a95]">
                  <tr className="border-b border-[#e4e4e0]">
                    <th className="px-3 py-2 font-normal">Звено</th>
                    {snapshots.map((x) => (
                      <th key={x.id} className="px-3 py-2 text-right font-normal">
                        <div className="text-[#111110]">{x.label}</div>
                        <div>{span(x.window_from, x.window_to)}</div>
                      </th>
                    ))}
                    {now && compare && (
                      <th className="px-3 py-2 text-right font-normal">
                        <div className="text-[#111110]">Сейчас</div>
                        <div>{span(compare.from, compare.to)}</div>
                      </th>
                    )}
                    <th className="px-3 py-2 text-right font-normal">Изменение</th>
                  </tr>
                </thead>
                <tbody>
                  {FUNNEL_LINES.map((line) => {
                    const fmt = line.money ? rub : num
                    const was = base.metrics[line.key] ?? null
                    const cur = now ? now[line.key] : null
                    const diff = was === null || cur === null ? null : cur - was
                    return (
                      <tr key={line.key} className="border-b border-[#e4e4e0] last:border-0">
                        <td className={`px-3 py-1.5 ${line.sub ? 'pl-7 text-[#111110]/70' : 'font-medium text-[#111110]'}`}>{line.label}</td>
                        {snapshots.map((x) => (
                          <td key={x.id} className="px-3 py-1.5 text-right tabular-nums">
                            {fmt(x.metrics[line.key] ?? null)}
                          </td>
                        ))}
                        {now && <td className="px-3 py-1.5 text-right tabular-nums">{fmt(cur)}</td>}
                        <td className="px-3 py-1.5 text-right tabular-nums text-[#111110]/70">
                          {diff === null ? '—' : `${diff > 0 ? '+' : ''}${fmt(diff)}`}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {snapshots.some((x) => x.notes && Object.keys(x.notes).length) && (
              <div className="mt-3 grid gap-2">
                {snapshots
                  .filter((x) => x.notes && Object.keys(x.notes).length)
                  .map((x) => (
                    <div key={x.id} className="rounded-xl border border-[#e4e4e0] bg-white p-4 text-sm">
                      <div className="font-medium text-[#111110]">{x.label} — поиск и площадки на день снимка</div>
                      <ul className="mt-1 grid gap-1 text-[#111110]/80">
                        {Object.entries(x.notes!).map(([k, v]) => (
                          <li key={k}>
                            <span className="text-[#9a9a95]">{k}:</span> {v}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
              </div>
            )}
          </>
        )}
        <div className="mt-4">
          <SnapshotForm site={site.slug} suggested={base ? `Точка ${snapshots.length} — ${short(today)}` : 'Точка 0 — до Директа'} />
        </div>
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold text-[#111110]">По неделям (четверг — среда)</h2>
        <div className="mt-3 overflow-x-auto rounded-xl border border-[#e4e4e0] bg-white">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-[#9a9a95]">
              <tr className="border-b border-[#e4e4e0]">
                <th className="px-3 py-2 font-normal">Неделя</th>
                <th className="px-3 py-2 text-right font-normal">Расход</th>
                <th className="px-3 py-2 text-right font-normal">Визиты</th>
                <th className="px-3 py-2 text-right font-normal">из поиска</th>
                <th className="px-3 py-2 text-right font-normal">с рекламы</th>
                <th className="px-3 py-2 text-right font-normal">Обращения</th>
                <th className="px-3 py-2 text-right font-normal">с рекламы</th>
                <th className="px-3 py-2 text-right font-normal">Заявки в amoCRM</th>
                <th className="px-3 py-2 text-right font-normal">с рекламы</th>
                <th className="px-3 py-2 text-right font-normal">₽ за заявку с рекламы</th>
                <th className="px-3 py-2 text-right font-normal">Успешно</th>
              </tr>
            </thead>
            <tbody>
              {[...weeks].reverse().map((w) => {
                const x = buildFunnel(rows, site, w.from, w.to)
                return (
                  <tr key={w.from} className="border-b border-[#e4e4e0] last:border-0">
                    <td className="px-3 py-1.5 text-[#111110]">
                      {span(w.from, w.to)}
                      {w.partial && <span className="text-[#9a9a95]"> · идёт</span>}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{rub(x.spend)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{num(x.visits)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{num(x.search)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{num(x.adVisits)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{num(x.contacts)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{num(x.contactsAd)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{num(x.crm)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{num(x.crmPaid)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{rub(unitCost(x.spend, x.crmPaid))}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{num(x.won)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <p className="mt-6 text-xs text-[#9a9a95]">
        Визиты и обращения — Метрика, по последнему значимому источнику; «с рекламы» — источник «Реклама». Заявки — amoCRM по дню создания,
        «с рекламы» — по меткам формы (utm_medium cpc/cpm или yclid). Расход — Директ через Метрику, как в кабинете. Сбор каждую ночь в 05:40 МСК,
        последние 35 дней пересчитываются.
      </p>
    </div>
  )
}
