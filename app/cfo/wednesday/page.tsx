import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getRole } from '@/lib/getRole'
import { createServiceClient } from '@/lib/supabase-service'
import { finWeekOf, monthPeriods, type StoredPeriod } from '@/lib/finweek'
import { loadFundFree } from '@/lib/finplan/availability'
import { reconcileAccount, flowsFrom, accountLabel, type BalanceRow } from '@/lib/accountRecon'
import { MODEL_UNIT, earnBlock, incomeBlock, cashBlock, decideBlock, type Figure, type EntryRow, type Req } from '@/lib/finplan/wednesday'
import type { BreakevenModel } from '@/lib/breakeven'

// ФП Ф7 (docs/finplan/FINPLAN_ROUTE.md): главный экран недели — четыре вопроса ТЗ §1.
// Расчёты — lib/finplan/wednesday.ts; каждая сумма раскрывается строками, из
// которых сложена.

export const dynamic = 'force-dynamic'

const RUB = (n: number) => Math.round(n).toLocaleString('ru-RU') + ' ₽'
const DD = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`

function Fig({ title, f, tone, empty, sign }: { title: string; f: Figure; tone?: string; empty?: string; sign?: boolean }) {
  return (
    <details className="group border-t border-[#f0f0ee] first:border-t-0">
      <summary className="flex justify-between gap-3 py-2 cursor-pointer list-none text-[13px]">
        <span className="text-[#4b4b47]">{title} <span className="text-[#9a9a95] group-open:hidden">›</span></span>
        <span className={`font-mono font-semibold ${tone ?? 'text-[#111110]'}`}>{sign && f.amount > 0 ? '+' : ''}{RUB(f.amount)}</span>
      </summary>
      <div className="pb-2 pl-3">
        {f.lines.length === 0 && <p className="text-[12px] text-[#9a9a95]">{empty ?? 'строк нет'}</p>}
        {f.lines.map(l => (
          <div key={l.key} className="flex justify-between gap-3 text-[12px] py-0.5">
            <span className="text-[#4b4b47] min-w-0">
              {l.date && <span className="text-[#9a9a95] mr-1.5">{DD(l.date)}</span>}{l.label}
              {l.note && <span className="block text-[10px] text-[#9a9a95]">{l.note}</span>}
            </span>
            <span className="font-mono text-[#111110] shrink-0">{RUB(l.amount)}</span>
          </div>
        ))}
        {f.lines.length > 1 && (
          <div className="flex justify-between text-[12px] pt-1 mt-1 border-t border-dashed border-[#e4e4e0]">
            <span className="text-[#9a9a95]">итого {f.lines.length} строк</span>
            <span className="font-mono font-semibold">{RUB(f.amount)}</span>
          </div>
        )}
      </div>
    </details>
  )
}

function Plain({ title, value, hint, tone }: { title: string; value: string; hint?: string; tone?: string }) {
  return (
    <div className="flex justify-between gap-3 py-2 border-t border-[#f0f0ee] first:border-t-0 text-[13px]">
      <span className="text-[#4b4b47]">{title}{hint && <span className="block text-[11px] text-[#9a9a95]">{hint}</span>}</span>
      <span className={`font-mono font-semibold shrink-0 ${tone ?? 'text-[#111110]'}`}>{value}</span>
    </div>
  )
}

function Card({ n, q, children }: { n: number; q: string; children: React.ReactNode }) {
  return (
    <section className="bg-white rounded-xl border border-[#e4e4e0] p-4">
      <p className="text-[11px] font-bold uppercase tracking-widest text-[#9a9a95]">{n}</p>
      <h2 className="text-[15px] font-semibold text-[#111110] mb-1">{q}</h2>
      {children}
    </section>
  )
}

export default async function WednesdayPage({ searchParams }: { searchParams: Promise<{ unit?: string }> }) {
  const role = await getRole()
  if (role !== 'admin' && role !== 'ceo' && role !== 'cfo') redirect('/')
  const unit = (await searchParams).unit === 'ip' ? 'ip' : 'ooo'
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' })
  const ym = today.slice(0, 7)
  const week = finWeekOf(today)
  const periods = monthPeriods(ym)
  const from = periods[0].week.start
  const to = periods[periods.length - 1].end
  const svc = createServiceClient()

  const [fundsQ, entriesQ, subsQ, planQ, modelQ, versionQ, balQ, reqQ, dirQ] = await Promise.all([
    svc.from('cashflow_funds').select('id,name').eq('unit', unit),
    svc.from('cashflow_entries').select('id,entry_date,kind,subfund_id,amount,counterparty,comment').eq('unit', unit)
      .gte('entry_date', from).lte('entry_date', to).range(0, 19999),
    svc.from('cashflow_subfunds').select('id,non_income'),
    svc.from('cashflow_month_plans').select('plan_amount,periods,approved_at').eq('unit', unit).eq('month', ym).maybeSingle(),
    svc.from('finplan_models').select('data').eq('unit', MODEL_UNIT[unit]).maybeSingle(),
    svc.from('finplan_model_versions').select('version,data,approved_by,approved_at').eq('month', ym).order('version', { ascending: false }).limit(1).maybeSingle(),
    svc.from('cashflow_account_balances').select('account,as_of,balance,source').eq('unit', unit).order('as_of'),
    svc.from('payment_requests').select('id,fund_id,amount,approved_amount,status,week_end,closed_at,decision,counterparty,comment,created_by_name')
      .eq('unit', unit).neq('status', 'cancelled').range(0, 9999),
    svc.from('fp_directives').select('status,exec_by,final_by').eq('unit', unit).eq('week_end', week.end).maybeSingle(),
  ])
  const failed = [fundsQ, entriesQ, subsQ, planQ, modelQ, versionQ, balQ, reqQ, dirQ].find(x => x.error)
  if (failed?.error) throw new Error(failed.error.message)

  const balances = ((balQ.data ?? []) as BalanceRow[]).map(b => ({ ...b, balance: Number(b.balance) }))
  const anchorFrom = balances[0]?.as_of ?? today
  const [accEntries, transfers, unposted, fundFree] = await Promise.all([
    svc.from('cashflow_entries').select('account,entry_date,kind,amount').eq('unit', unit).gt('entry_date', anchorFrom).range(0, 19999),
    svc.from('cashflow_transfers').select('op_date,from_account,to_account,amount').eq('unit', unit),
    svc.from('bank_statement_rows').select('account,op_date,direction,amount').eq('unit', unit).eq('status', 'new').range(0, 4999),
    loadFundFree(svc, unit, today),
  ])
  for (const x of [accEntries, transfers, unposted]) if (x.error) throw new Error(x.error.message)

  const fundName = new Map(((fundsQ.data ?? []) as { id: number; name: string }[]).map(f => [f.id, f.name]))
  const nonIncome = new Set(((subsQ.data ?? []) as { id: number; non_income: boolean }[]).filter(s => s.non_income).map(s => s.id))
  const plan = planQ.data as { plan_amount: number; periods: StoredPeriod[] | null; approved_at: string | null } | null
  const monthPlan = plan ? Number(plan.plan_amount) : null
  const version = versionQ.data as { version: number; data: Record<string, BreakevenModel>; approved_by: string | null } | null
  const model = version?.data?.[MODEL_UNIT[unit]] ?? (modelQ.data as { data: BreakevenModel } | null)?.data ?? null

  const flows = flowsFrom((accEntries.data ?? []) as { account: string | null; entry_date: string; kind: string; amount: number }[],
    (transfers.data ?? []) as { op_date: string; from_account: string; to_account: string; amount: number }[])
  const unp = ((unposted.data ?? []) as { account: string | null; op_date: string; direction: string; amount: number }[])
    .filter(u => u.account).map(u => ({ account: u.account as string, date: u.op_date, delta: u.direction === 'in' ? Number(u.amount) : -Number(u.amount) }))
  const accounts = [...new Set([...balances.map(b => b.account), ...flows.map(f => f.account)])].sort()
  const recons = accounts.map(a => reconcileAccount(a, balances, flows, unp, today))
  const reqs = (reqQ.data ?? []) as Req[]

  const earn = earnBlock(model && Object.keys(model).length ? model : null, monthPlan, !!plan?.approved_at)
  const inc = incomeBlock(ym, today, monthPlan, plan?.periods, (entriesQ.data ?? []) as EntryRow[], nonIncome)
  const cash = cashBlock(recons, accountLabel, fundFree.free, fundName, reqs, fundFree.pays, fundFree.finalWeeks)
  const decide = decideBlock(week.end, reqs, fundFree.pays, fundFree.free, fundName)
  const dir = dirQ.data as { status: string; exec_by: string | null; final_by: string | null } | null
  const cur = inc.period
  const curPeriod = periods.find(p => today >= p.start && today <= p.end)
  const wedLabel = curPeriod ? (curPeriod.tail ? `до конца месяца (${DD(curPeriod.end)})` : `к среде ${DD(curPeriod.end)}`) : ''
  const fundsVsBank = cash.balances.lines.length ? Math.round((cash.balances.amount - cash.inFunds.amount) * 100) / 100 : null

  return (
    <div className="min-h-screen bg-[#f5f5f3] px-4 py-6">
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="flex items-baseline justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-[20px] font-semibold text-[#111110]">Среда · финансовое планирование</h1>
            <p className="text-[12px] text-[#9a9a95]">
              {new Date(ym + '-15').toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })} · финнеделя {DD(week.start)}–{DD(week.end)} · сегодня {DD(today)}
            </p>
          </div>
          <div className="flex gap-1 text-[12px]">
            {(['ooo', 'ip'] as const).map(u => (
              <Link key={u} href={`/cfo/wednesday?unit=${u}`}
                className={`px-3 py-1.5 rounded-lg border ${u === unit ? 'bg-[#111110] text-white border-[#111110]' : 'border-[#e4e4e0] text-[#4b4b47] bg-white'}`}>
                {u === 'ooo' ? 'ООО · производство' : 'ИП · розница'}
              </Link>
            ))}
          </div>
        </div>
        <p className="text-[11px] text-[#9a9a95]">Нажмите на сумму — откроются строки, из которых она сложена.</p>

        <Card n={1} q="Сколько нужно заработать за месяц?">
          <Plain title="Точка безубыточности (ТБ1)" hint="постоянные расходы / доля маржи"
            value={earn.tb1 == null ? '—' : RUB(earn.tb1)} />
          <Plain title="С фондами из маржи (ТБ2)" hint="постоянные / (доля маржи × (1 − доля фондов))"
            value={earn.tb2 == null ? '—' : RUB(earn.tb2)} />
          {earn.why && <p className="text-[12px] text-amber-700 py-1">{earn.why}</p>}
          <Fig title="План выручки по направлениям" f={earn.revenuePlan} empty="в модели нет направлений" />
          <Plain title="План денежных поступлений" hint={earn.cashPlan == null ? 'не задан — «Бухгалтерия → Финнеделя»' : earn.cashPlanApproved ? 'разбивка по неделям утверждена' : 'разбивка не утверждена'}
            value={earn.cashPlan == null ? '—' : RUB(earn.cashPlan)} />
          <p className="text-[11px] text-[#9a9a95] pt-1">
            {version ? `Модель — утверждённая версия ${version.version} на месяц${version.approved_by ? ` (${version.approved_by})` : ''}.` : 'Модель на месяц не утверждена — показана текущая.'}{' '}
            <Link href="/cfo/breakeven" className="underline">Точка безубыточности</Link>
          </p>
        </Card>

        <Card n={2} q={`Сколько денег должно прийти ${wedLabel}?`}>
          {monthPlan == null ? (
            <p className="text-[13px] text-amber-700">План поступлений на месяц не задан — без него нечего сравнивать. Задать: <Link href="/accounting" className="underline">Бухгалтерия → Финнеделя</Link>.</p>
          ) : (
            <>
              <Fig title={`План периода ${cur ? `${DD(cur.period.start)}–${DD(cur.period.end)}` : ''}`} f={inc.periodPlan} />
              <Fig title="Пришло от клиентов за период" f={inc.periodFact} empty="за период денег от клиентов нет" />
              <Fig title={`План нарастающим ${wedLabel}`} f={inc.cumPlan} />
              <Fig title={`Пришло от клиентов с 1-го по ${DD(today)}`} f={inc.factToDate} empty="в месяце денег от клиентов нет" />
              <Plain title={inc.gap < 0 ? 'Отставание от плана' : 'Опережение плана'}
                value={RUB(Math.abs(inc.gap))} tone={inc.gap < 0 ? 'text-red-600' : 'text-emerald-700'}
                hint="пришло с 1-го минус план нарастающим" />
            </>
          )}
          <p className="text-[11px] text-[#9a9a95] pt-1">Займы, вклад учредителя и прочие поступления не от клиентов в план не входят.</p>
        </Card>

        <Card n={3} q="Сколько денег есть сейчас и сколько можно одобрить?">
          {cash.balances.lines.length
            ? <Fig title="На счетах и в кассе" f={cash.balances} />
            : <Plain title="На счетах и в кассе" value="—" tone="text-amber-700"
                hint="остаток неизвестен: нет опорного остатка — загрузите выписку или введите остаток в «Бухгалтерия → Финнеделя»" />}
          {cash.noAnchor.length > 0 && <p className="text-[11px] text-amber-700">Без опорного остатка, в сумму не вошли: {cash.noAnchor.join(', ')}</p>}
          <Fig title="В фондах" f={cash.inFunds} sign={false} />
          <Fig title="Зарезервировано" f={cash.reserved} empty="одобренных и не оплаченных заявок в утверждённых неделях нет" />
          <Fig title="Свободно к одобрению" f={cash.free} tone={cash.free.amount < 0 ? 'text-red-600' : 'text-emerald-700'} />
          {fundsVsBank != null && Math.abs(fundsVsBank) >= 1 && (
            <p className="text-[11px] text-amber-700 pt-1">На счетах {fundsVsBank > 0 ? 'больше' : 'меньше'}, чем в фондах, на {RUB(Math.abs(fundsVsBank))}: деньги прошлых месяцев и не распределённые недели в фонды этого месяца не входят.</p>
          )}
        </Card>

        <Card n={4} q={`Что решить на неделе до ср ${DD(week.end)}?`}>
          <Fig title="Заявки на рассмотрении" f={decide.pending} empty="заявок на эту неделю нет" />
          <Fig title="Дефицит по фондам" f={decide.deficit} tone={decide.deficit.amount > 0 ? 'text-red-600' : undefined} empty="запрошенное помещается в свободное" />
          <Fig title="Одобрено и не оплачено" f={decide.approvedUnpaid} empty="неоплаченных одобренных заявок нет" />
          <Plain title="Директива недели"
            value={dir?.status === 'final' ? 'утверждена' : dir?.status === 'exec_ok' ? 'ждёт CFO' : 'не утверждена'}
            hint={dir?.final_by ? `окончательно: ${dir.final_by}` : dir?.exec_by ? `исп. директор: ${dir.exec_by}` : 'исп. директор → CFO, вкладка «Комитет»'}
            tone={dir?.status === 'final' ? 'text-emerald-700' : 'text-amber-700'} />
          <p className="text-[11px] pt-1"><Link href="/accounting" className="underline text-[#4b4b47]">Заявки и Комитет — в Бухгалтерии</Link></p>
        </Card>
      </div>
    </div>
  )
}
