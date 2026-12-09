'use client'

// Бухгалтерия (Б1): ОДДС по фондам владельца + ввод операций.
// Структура = Google-листы «ИП ДДС»/«ООО ДДС»: фонд (жёлтая строка) → подфонды,
// свёрнуты, клик раскрывает. Классы: переменные → маржа → постоянные → фонды.
// Вносят Алёна и Екатерина (роль accountant); видят также cfo/admin/ceo.

import { Fragment, useEffect, useState, useCallback, useMemo } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase-browser'
import { RequestsTab, CommitteeTab } from '@/components/accounting/RequestsTabs'
import { FinweekTab } from '@/components/accounting/FinweekTab'
import { NotesTab } from '@/components/accounting/NotesTab'
import { UnpostedTab } from '@/components/accounting/UnpostedTab'
import { DocumentsTab } from '@/components/accounting/DocumentsTab'
import { BankTab } from '@/components/accounting/BankTab'
import { PayrollTab } from '@/components/accounting/PayrollTab'
import { TaxesTab } from '@/components/accounting/TaxesTab'
import { CounterpartiesTab } from '@/components/accounting/CounterpartiesTab'
import { AuditTab } from '@/components/accounting/AuditTab'
import { QueueTab } from '@/components/accounting/QueueTab'
import StatementUpload from '@/components/accounting/StatementUpload'
import { loadJson, sendOrToast, toast } from '@/lib/toast'
import { confirmDialog, promptDialog } from '@/lib/dialog'
import { readPaged } from '@/lib/money/paged'
import { queueCounts, queueTotal, type Count, type QueueSnapshot } from '@/lib/accounting/queue'
import { ACCOUNTING_GROUPS, groupOfTab, tabItem } from '@/lib/accounting/sections'
import PostingRulesTab from '@/components/accounting/PostingRulesTab'
import MoneyMonthCards from '@/components/accounting/MoneyMonthCards'
import { MEM_KEYS, safeMonth, safeTab, safeUnit } from '@/lib/accounting/screenMemory'
import { fundPlan, parsePlan } from '@/lib/accounting/fundPlan'
import { writeFailure } from '@/lib/rlsWrite'
import { applyFilters, EMPTY_FILTERS, filtersActive, type Filters } from '@/lib/accounting/listFilter'
import { ListFilters } from '@/components/accounting/ListFilters'

type Fund = { id: number; unit: string; flow: string; fund_class: string; name: string; percent: number | null; sort: number; active: boolean }
type Subfund = { id: number; fund_id: number; name: string; sort: number; active: boolean }
type Account = { id: number; unit: string; name: string; sort: number }
type Entry = { id: number; entry_date: string; unit: string; kind: string; fund_id: number; subfund_id: number | null; amount: number; account: string | null; counterparty: string | null; comment: string | null; entered_by_name: string | null; attachment_path: string | null }

const RUB = (n: number) => Math.round(n).toLocaleString('ru-RU') + ' ₽'
const CLASS_LABEL: Record<string, string> = { variable: 'Переменные расходы', fixed: 'Постоянные расходы', fund: 'Фонды' }
const monthLabel = (ym: string) => {
  const [y, m] = ym.split('-').map(Number)
  return ['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'][m - 1] + ' ' + y
}
// Счётчик на вкладке: сколько ждёт; источник не загрузился — «!», а не пусто и не 0.
function TabBadge({ value, tone = 'amber' }: { value: Count | undefined; tone?: 'amber' | 'dark' }) {
  if (value === undefined || value === null || value === 0) return null
  if (typeof value === 'object') {
    return <span title={`Не загрузилось: ${value.error}`} className="ml-1.5 px-1.5 py-0.5 rounded-full bg-red-100 text-red-700 text-[11px] font-semibold">!</span>
  }
  return (
    <span className={`ml-1.5 px-1.5 py-0.5 rounded-full text-[11px] font-semibold ${tone === 'dark' ? 'bg-[#111110] text-white' : 'bg-amber-100 text-amber-800'}`}>{value}</span>
  )
}

const shiftMonth = (ym: string, d: number) => {
  const [y, m] = ym.split('-').map(Number)
  const t = y * 12 + (m - 1) + d
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`
}

export default function AccountingPage() {
  const sb = createClient()
  // Стартовая вкладка — «Ждут действия»: бухгалтер входит в свою очередь, а не в ОДДС.
  const [tab, setTab] = useState<'queue' | 'odds' | 'finweek' | 'entry' | 'unposted' | 'bank' | 'rules' | 'payroll' | 'taxes' | 'partners' | 'docs' | 'audit' | 'requests' | 'committee' | 'notes'>('queue')
  const [queue, setQueue] = useState<QueueSnapshot | null>(null)
  const [queueErr, setQueueErr] = useState<string | null>(null)
  const [queueLoading, setQueueLoading] = useState(true)
  const [queueTick, setQueueTick] = useState(0)
  const [locked, setLocked] = useState(false)
  const [log, setLog] = useState<{ id: number; entry_id: number; action: string; entry_date: string; actor: string | null; at: string; amount: number }[]>([])
  const [myRole, setMyRole] = useState('')
  const [myName, setMyName] = useState('')
  const [unit, setUnit] = useState<'ip' | 'ooo'>('ip')
  const [month, setMonth] = useState('')
  const [funds, setFunds] = useState<Fund[]>([])
  const [subfunds, setSubfunds] = useState<Subfund[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [entries, setEntries] = useState<Entry[]>([])
  // План подфонда в месяц (оклад человека и т.п.) — состав фонда; черновик ввода до ухода из поля
  const [plans, setPlans] = useState<Map<number, number>>(new Map())
  const [planDraft, setPlanDraft] = useState<Record<number, string>>({})
  const [open, setOpen] = useState<Set<number>>(new Set())
  const [loading, setLoading] = useState(true)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [dataTick, setDataTick] = useState(0)
  const [periodErr, setPeriodErr] = useState<string | null>(null)
  const [periodTick, setPeriodTick] = useState(0)
  const [fundForm, setFundForm] = useState<{ name: string; cls: 'variable' | 'fixed' | 'fund' } | null>(null)
  const [fundSaving, setFundSaving] = useState(false)

  // форма ввода
  const [fDate, setFDate] = useState('')
  const [fKind, setFKind] = useState<'in' | 'out'>('out')
  const [fFund, setFFund] = useState<number | 0>(0)
  const [fSub, setFSub] = useState<number | 0>(0)
  const [fAmount, setFAmount] = useState('')
  const [fAccount, setFAccount] = useState('')
  const [fCp, setFCp] = useState('')
  const [fComment, setFComment] = useState('')
  const [saving, setSaving] = useState(false)
  // Фильтры списка операций месяца (пожелание Алёны 09.12.2026).
  const [entryFilters, setEntryFilters] = useState<Filters>(EMPTY_FILTERS)

  // У5: возвращаем человека туда, где он был. Вкладка и юнит живут долго, месяц —
  // только в этом окне: иначе 1 января кабинет открылся бы на декабре.
  useEffect(() => {
    const d = new Date()
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMonth(safeMonth(sessionStorage.getItem(MEM_KEYS.month), today))
    setFDate(d.toISOString().slice(0, 10))
    setUnit(safeUnit(localStorage.getItem(MEM_KEYS.unit)))
    const savedTab = safeTab(localStorage.getItem(MEM_KEYS.tab))
    if (savedTab !== 'queue') setTab(savedTab)
    sb.auth.getUser().then(({ data: { user } }) => {
      if (!user) return
      sb.from('users').select('role,name').eq('id', user.id).maybeSingle().then(({ data }) => {
        const u = data as { role?: string; name?: string } | null
        setMyRole(u?.role ?? '')
        setMyName(u?.name ?? user.email ?? '')
        if (u?.role === 'buyer') setTab('requests')
      })
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])


  const reloadData = () => setDataTick(t => t + 1)
  const reloadPeriod = () => setPeriodTick(t => t + 1)

  // Фонды и операции месяца — постранично и с ошибкой на экране: молча пустой
  // справочник выглядел как «операций нет», а ОДДС показывал нули.
  useEffect(() => {
    if (!month) return
    let alive = true
    const from = `${month}-01`
    const to = `${shiftMonth(month, 1)}-01`
    Promise.all([
      readPaged(() => sb.from('cashflow_funds').select('*').eq('active', true).order('sort').order('id')),
      readPaged(() => sb.from('cashflow_subfunds').select('*').eq('active', true).order('sort').order('id')),
      readPaged(() => sb.from('cashflow_accounts').select('*').eq('active', true).order('sort').order('id')),
      readPaged(() => sb.from('cashflow_entries').select('*').gte('entry_date', from).lt('entry_date', to).order('id', { ascending: false })),
      readPaged(() => sb.from('cashflow_subfund_plans').select('subfund_id,plan_monthly').order('subfund_id')),
    ]).then(([f, s, a, e, pl]) => {
      if (!alive) return
      setFunds(f as Fund[])
      setSubfunds(s as Subfund[])
      setAccounts(a as Account[])
      setEntries(e as Entry[])
      setPlans(new Map(pl.map(r => [Number(r.subfund_id), Number(r.plan_monthly)])))
      setLoadErr(null)
      setLoading(false)
    }).catch((e: unknown) => {
      if (!alive) return
      setLoadErr(e instanceof Error ? e.message : String(e))
      setLoading(false)
    })
    return () => { alive = false }
  }, [sb, month, dataTick])

  useEffect(() => {
    if (!month) return
    let alive = true
    loadJson<{ locked: boolean; log: typeof log }>(`/api/accounting/period?unit=${unit}&month=${month}`).then(res => {
      if (!alive) return
      if (res.error !== null) { setPeriodErr(res.error); return }
      setLocked(!!res.data.locked)
      setLog(res.data.log ?? [])
      setPeriodErr(null)
    })
    return () => { alive = false }
  }, [unit, month, periodTick])

  async function togglePeriod() {
    const ok = await confirmDialog(locked
      ? { title: 'Открыть месяц заново?', text: 'Правки операций этого месяца снова станут возможны.', confirmLabel: 'Открыть месяц' }
      : { title: 'Закрыть месяц?', text: 'После этого операции месяца нельзя будет ни добавить, ни изменить.', confirmLabel: 'Закрыть месяц', danger: true })
    if (!ok) return
    const r = await sendOrToast(locked ? 'Месяц не открыт' : 'Месяц не закрыт', '/api/accounting/period', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ unit, month, action: locked ? 'unlock' : 'lock' }),
    })
    if (r) {
      const j = await r.json().catch(() => ({})) as { locked?: boolean }
      toast.success(j.locked ? 'Месяц закрыт' : 'Месяц открыт')
    }
    reloadPeriod()
  }

  const isFin = ['accountant', 'cfo', 'admin', 'ceo'].includes(myRole)
  const isBuyer = myRole === 'buyer'

  // Пишем то, что человек выбрал сам. Закупщику вкладку не запоминаем: у него она одна.
  useEffect(() => { if (!isBuyer) localStorage.setItem(MEM_KEYS.tab, tab) }, [tab, isBuyer])
  useEffect(() => { localStorage.setItem(MEM_KEYS.unit, unit) }, [unit])
  useEffect(() => { if (month) sessionStorage.setItem(MEM_KEYS.month, month) }, [month])

  // Очередь «ждут действия» и счётчики вкладок — один запрос; закупщику не нужен.
  useEffect(() => {
    if (!myRole || isBuyer) return
    let alive = true
    loadJson<QueueSnapshot>('/api/accounting/queue').then(res => {
      if (!alive) return
      if (res.error !== null) setQueueErr(res.error)
      else { setQueue(res.data); setQueueErr(null) }
      setQueueLoading(false)
    })
    return () => { alive = false }
  }, [myRole, isBuyer, queueTick])
  const reloadQueue = () => { setQueueLoading(true); setQueueTick(n => n + 1) }
  const counts = queue ? queueCounts(queue) : null
  const failAll: Count | undefined = queueErr ? { error: queueErr } : undefined
  const tabCount = (k: string): Count | undefined => {
    if (k === 'queue') return counts ? queueTotal(counts).total : failAll
    if (k === 'bank') return counts ? counts.bank : failAll
    if (k === 'audit') return counts ? counts.audit : failAll
    if (k === 'docs') return counts ? counts.invoices : failAll
    if (k === 'unposted') return counts ? counts.unposted : failAll
    return undefined
  }
  const unitFunds = useMemo(() => funds.filter(f => f.unit === unit), [funds, unit])
  const unitEntries = useMemo(() => entries.filter(e => e.unit === unit), [entries, unit])
  const shownEntries = applyFilters(unitEntries, entryFilters, e => ({
    text: [e.counterparty, e.comment, e.account, funds.find(f => f.id === e.fund_id)?.name, subfunds.find(x => x.id === e.subfund_id)?.name],
    amount: Number(e.amount),
    status: e.kind,
    date: e.entry_date,
  }))

  const sumFund = useCallback((fundId: number) => unitEntries.filter(e => e.fund_id === fundId).reduce((s, e) => s + Number(e.amount), 0), [unitEntries])
  const sumSub = useCallback((subId: number) => unitEntries.filter(e => e.subfund_id === subId).reduce((s, e) => s + Number(e.amount), 0), [unitEntries])

  const income = unitFunds.filter(f => f.fund_class === 'income').reduce((s, f) => s + sumFund(f.id), 0)
  const variable = unitFunds.filter(f => f.fund_class === 'variable').reduce((s, f) => s + sumFund(f.id), 0)
  const margin = income - variable
  const fixedAndFunds = unitFunds.filter(f => ['fixed', 'fund'].includes(f.fund_class)).reduce((s, f) => s + sumFund(f.id), 0)

  // Автоподстановка фонда/подфонда по контрагенту (последняя операция)
  async function onCpBlur() {
    if (!fCp.trim() || fFund) return
    const { data } = await sb.from('cashflow_entries')
      .select('fund_id, subfund_id, account')
      .eq('unit', unit).ilike('counterparty', fCp.trim())
      .order('id', { ascending: false }).limit(1).maybeSingle()
    const last = data as { fund_id: number; subfund_id: number | null; account: string | null } | null
    if (last) {
      setFFund(last.fund_id)
      setFSub(last.subfund_id ?? 0)
      if (last.account) setFAccount(last.account)
      toast.info('Фонд подставлен по контрагенту')
    }
  }

  async function addSubfund(fundId: number) {
    const fund = funds.find(f => f.id === fundId)
    const raw = await promptDialog({
      title: 'Новый подфонд',
      text: fund ? `В фонде «${fund.name}»` : undefined,
      label: 'Название',
      confirmLabel: 'Добавить',
    })
    const name = raw?.trim()
    if (!name) return
    const { error } = await sb.from('cashflow_subfunds').insert({ fund_id: fundId, name, sort: 99 })
    if (error) { toast.error('Подфонд не добавлен', { detail: error.message }); return }
    toast.success(`Подфонд «${name}» добавлен`)
    reloadData()
  }

  // Класс фонда выбирается из списка: раньше вводили «1/2/3» в системном окне, и любая
  // опечатка молча превращалась в «постоянные».
  async function addFund() {
    if (!fundForm) return
    const name = fundForm.name.trim()
    if (!name) { toast.error('Нужно название фонда'); return }
    setFundSaving(true)
    const { error } = await sb.from('cashflow_funds').insert({ unit, flow: 'out', fund_class: fundForm.cls, name, sort: 98 })
    setFundSaving(false)
    if (error) { toast.error('Фонд не добавлен', { detail: error.message }); return }
    toast.success(`Фонд «${name}» добавлен`)
    setFundForm(null)
    reloadData()
  }

  // План постоянный, а не помесячный: оклад вписывают один раз, закрытый месяц его не держит.
  async function savePlan(subId: number) {
    const raw = planDraft[subId]
    if (raw === undefined) return
    const v = parsePlan(raw)
    if (Number.isNaN(v)) { toast.error('План — сумма числом, например 80 000'); return }
    const was = plans.get(subId) ?? null
    const dropDraft = () => setPlanDraft(d => { const n = { ...d }; delete n[subId]; return n })
    if (v === was) { dropDraft(); return }
    const res = v == null
      ? await sb.from('cashflow_subfund_plans').delete().eq('subfund_id', subId).select('subfund_id')
      : await sb.from('cashflow_subfund_plans').upsert({ subfund_id: subId, plan_monthly: v, updated_by: myName || null, updated_at: new Date().toISOString() }).select('subfund_id')
    const fail = writeFailure(res, v == null ? 'delete' : 'save')
    if (fail) { toast.error(fail); return }
    setPlans(prev => { const n = new Map(prev); if (v == null) n.delete(subId); else n.set(subId, v); return n })
    dropDraft()
    toast.success(v == null ? 'План снят' : 'План сохранён')
  }

  async function attach(entryId: number, file: File) {
    const body = new FormData()
    body.append('entry_id', String(entryId))
    body.append('file', file)
    const r = await sendOrToast('Вложение не сохранено', '/api/accounting/entry-attachment', { method: 'POST', body })
    if (!r) return
    toast.success('Вложение сохранено')
    reloadData()
  }

  async function saveEntry() {
    const amount = Number(fAmount.replace(/\s/g, '').replace(',', '.'))
    if (!fFund || !(amount > 0)) { toast.error('Выберите фонд и сумму больше нуля'); return }
    setSaving(true)
    const { data: { user } } = await sb.auth.getUser()
    let name: string | null = null
    if (user) {
      const { data: u } = await sb.from('users').select('name').eq('id', user.id).maybeSingle()
      name = (u as { name?: string } | null)?.name ?? user.email ?? null
    }
    const { error } = await sb.from('cashflow_entries').insert({
      entry_date: fDate, unit, kind: fKind, fund_id: fFund,
      subfund_id: fSub || null, amount, account: fAccount || null,
      counterparty: fCp.trim() || null, comment: fComment.trim() || null,
      entered_by: user?.id ?? null, entered_by_name: name,
    })
    setSaving(false)
    if (error) { toast.error('Операция не записана', { detail: error.message }); return }
    setFAmount(''); setFCp(''); setFComment(''); setFFund(0); setFSub(0)
    toast.success('Операция записана')
    reloadData()
  }

  if (loading) return <div className="min-h-screen bg-[#f5f5f3] flex items-center justify-center text-[13px] text-[#9a9a95]">Загрузка…</div>

  const fundRow = (f: Fund) => {
    const total = sumFund(f.id)
    const subs = subfunds.filter(s => s.fund_id === f.id)
    // Операции без подфонда: раньше они не попадали никуда, и сумма подфондов молча
    // была меньше фонда — раскрытие, которое не сходится с итогом (аудит итогов, A8).
    const subsSum = subs.reduce((acc, x) => acc + sumSub(x.id), 0)
    const noSub = Math.round((total - subsSum) * 100) / 100
    const isOpen = open.has(f.id)
    const isVar = f.fund_class === 'variable'
    // У поступлений плана подфондов нет — план выручки задаётся месяцем, не составом
    const planOn = f.fund_class !== 'income'
    const plan = planOn ? fundPlan(subs.map(x => x.id), plans) : null
    const planCell = (subId: number) => {
      const saved = plans.get(subId)
      if (!isFin) return <span className="w-24 sm:w-28 shrink-0 text-right font-mono text-[#9a9a95]">{saved != null ? RUB(saved) : '—'}</span>
      return (
        <input inputMode="decimal" placeholder="—" title="План в месяц: оклад человека или сумма статьи"
          value={planDraft[subId] ?? (saved != null ? String(saved) : '')}
          onChange={e => setPlanDraft(d => ({ ...d, [subId]: e.target.value }))}
          onBlur={() => savePlan(subId)}
          onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
          className="w-24 sm:w-28 shrink-0 text-right font-mono text-[13px] text-blue-700 bg-white border border-[#e4e4e0] rounded-md px-2 py-0.5 outline-none focus:border-[#111110]" />
      )
    }
    const bg = f.fund_class === 'income' ? 'bg-emerald-50 border-emerald-200' : isVar ? 'bg-amber-50 border-amber-200' : 'bg-white border-[#e4e4e0]'
    return (
      <div key={f.id}>
        <button onClick={() => setOpen(prev => { const n = new Set(prev); if (n.has(f.id)) n.delete(f.id); else n.add(f.id); return n })}
          className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg border ${bg} mb-1`}>
          <span className="text-[13px] font-semibold text-[#111110]">{isOpen ? '▾' : '▸'} {f.name}</span>
          <span className="text-[13px] font-mono text-[#4b4b47] text-right">
            {f.percent != null && <span className="text-[#9a9a95] mr-2">{f.percent}%</span>}
            {plan != null && <span className="text-[#6b6b66] mr-2">план {RUB(plan)} · факт</span>}
            {RUB(total)}
          </span>
        </button>
        {isOpen && (
          <div className="pl-6 pr-2 pb-2">
            {planOn && subs.length > 0 && (
              <div className="flex items-center gap-2 pb-1 text-[11px] text-[#9a9a95]">
                <span className="flex-1">План в месяц — оклад человека или сумма статьи; план фонда — их сумма</span>
                <span className="w-24 sm:w-28 shrink-0 text-right">план в месяц</span>
                <span className="w-24 sm:w-28 shrink-0 text-right">факт, {monthLabel(month).split(' ')[0]}</span>
              </div>
            )}
            {subs.map(s => (
              <div key={s.id} className="flex items-center gap-2 py-1 text-[13px] text-[#4b4b47]">
                <span className="flex-1 min-w-0 truncate">{s.name}</span>
                {planOn && planCell(s.id)}
                <span className={`font-mono text-right ${planOn ? 'w-24 sm:w-28 shrink-0' : ''}`}>{RUB(sumSub(s.id))}</span>
              </div>
            ))}
            {noSub !== 0 && (
              <div className="flex items-center gap-2 py-1 text-[13px] text-amber-700">
                <span className="flex-1">Без подфонда</span>
                {planOn && <span className="w-24 sm:w-28 shrink-0" />}
                <span className={`font-mono text-right ${planOn ? 'w-24 sm:w-28 shrink-0' : ''}`}>{RUB(noSub)}</span>
              </div>
            )}
            {(subs.length > 0 || noSub !== 0) && (
              <div className="flex items-center gap-2 py-1 mt-1 border-t border-[#f0f0ec] text-[12px] text-[#9a9a95]">
                <span className="flex-1">Итого по фонду</span>
                {planOn && <span className="w-24 sm:w-28 shrink-0 text-right font-mono">{plan != null ? RUB(plan) : '—'}</span>}
                <span className={`font-mono text-right ${planOn ? 'w-24 sm:w-28 shrink-0' : ''}`}>{RUB(subsSum + noSub)}</span>
              </div>
            )}
            {plan != null && (
              <p className="text-[12px] text-[#6b6b66] py-0.5">
                {plan >= total ? `Осталось по плану за месяц: ${RUB(plan - total)}` : `Сверх плана: ${RUB(total - plan)}`}
              </p>
            )}
            <button onClick={() => addSubfund(f.id)} className="text-[12px] text-blue-600 py-1">＋ добавить подфонд</button>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#f5f5f3] pb-16">
      <div className="bg-white border-b border-[#e4e4e0] px-4 pt-3 sm:pt-6 pb-0 sticky top-0 z-40">
        <div className="max-w-[760px] mx-auto">
          <div className="flex items-center justify-between">
            <h1 className="text-[17px] sm:text-[20px] font-bold text-[#111110] tracking-tight">🧾 Бухгалтерия</h1>
            <div className="flex bg-[#f0f0ec] rounded-[10px] p-[3px]">
              {(['ip', 'ooo'] as const).map(u => (
                <button key={u} onClick={() => setUnit(u)}
                  className={`px-4 py-1.5 rounded-lg text-[13px] font-medium ${unit === u ? 'bg-white shadow-sm text-[#111110]' : 'text-[#6b6b66]'}`}>
                  {u === 'ip' ? 'ИП' : 'ООО'}
                </button>
              ))}
            </div>
          </div>
          {/* У1: два этажа вместо ленты из 14 вкладок. Верхний — группы по вопросу,
              с которым приходит человек; нижний — экраны выбранной группы с подсказкой. */}
          {isBuyer ? (
            <div className="flex gap-1 mt-3 -mb-px">
              <button onClick={() => setTab('requests')}
                className="px-3.5 py-2 text-[13px] font-medium border-b-2 border-[#111110] text-[#111110]">
                Заявки на оплату
              </button>
            </div>
          ) : (
            <>
              <div className="flex gap-1 mt-3 overflow-x-auto no-scrollbar">
                {ACCOUNTING_GROUPS.map(g => {
                  const here = g.items.some(i => i.key === tab)
                  const n = g.items.reduce((acc, i) => {
                    const v = tabCount(i.key)
                    return acc + (typeof v === 'number' ? v : 0)
                  }, 0)
                  return (
                    <button key={g.key}
                      onClick={() => { if (!here) setTab(g.items[0].key) }}
                      className={`px-3.5 py-1.5 rounded-lg text-[13px] font-medium whitespace-nowrap flex-shrink-0 ${here ? 'bg-[#111110] text-white' : 'bg-[#f0f0ec] text-[#6b6b66]'}`}>
                      {g.title}
                      {n > 0 && <span className={`ml-1.5 text-[11px] ${here ? 'text-white/70' : 'text-[#9a9a95]'}`}>{n}</span>}
                    </button>
                  )
                })}
              </div>
              <div className="flex gap-1 mt-2 -mb-px overflow-x-auto no-scrollbar">
                {groupOfTab(tab).items.map(i => (
                  <Fragment key={i.key}>
                    <button onClick={() => setTab(i.key)} title={i.hint}
                      className={`px-3.5 py-2 text-[13px] font-medium border-b-2 whitespace-nowrap flex-shrink-0 ${tab === i.key ? 'border-[#111110] text-[#111110]' : 'border-transparent text-[#9a9a95]'}`}>
                      {i.label}
                      <TabBadge value={tabCount(i.key)} tone={i.key === 'queue' ? 'dark' : 'amber'} />
                    </button>
                    {/* Реестр УПД и отгрузки — отдельные страницы (ORDER_PANEL_ROUTE этап 8,
                        ACCOUNTING_FLOW_ROUTE Б3), закупщику закрыты. */}
                    {i.key === 'docs' && (
                      <>
                        <Link href="/accounting/upd"
                          className="px-3.5 py-2 text-[13px] font-medium border-b-2 border-transparent text-[#9a9a95] hover:text-[#111110] whitespace-nowrap flex-shrink-0">
                          УПД ↗
                        </Link>
                        <Link href="/accounting/shipments"
                          className="px-3.5 py-2 text-[13px] font-medium border-b-2 border-transparent text-[#9a9a95] hover:text-[#111110] whitespace-nowrap flex-shrink-0">
                          Отгрузки ↗
                        </Link>
                      </>
                    )}
                  </Fragment>
                ))}
              </div>
              <p className="hidden sm:block text-[12px] text-[#9a9a95] mt-1.5 mb-2">{tabItem(tab)?.hint ?? ''}</p>
            </>
          )}
        </div>
      </div>

      <div className="max-w-[760px] mx-auto px-4 pt-4">
        {loadErr && (
          <div className="mb-3 px-3 py-2 rounded-lg bg-red-50 text-red-700 text-[13px] flex items-center justify-between gap-3">
            <span>Фонды и операции месяца не загрузились: {loadErr}. Суммы ОДДС и списки фондов сейчас неполные.</span>
            <button onClick={() => { setLoading(true); reloadData() }} className="underline flex-shrink-0">повторить</button>
          </div>
        )}
        {tab === 'queue' && !isBuyer && (
          <div className="space-y-3">
            {/* Б10: выписка — первое, с чего начинается день бухгалтера, поэтому окно загрузки
                стоит выше очереди, а не внутри вкладки «Выписка». */}
            <StatementUpload
              onLoaded={() => reloadQueue()}
              onGo={(t, u) => { setUnit(u); setTab(t) }} />
            <QueueTab data={queue} error={queueErr} loading={queueLoading} onGo={setTab} onReload={reloadQueue} />
          </div>
        )}

        {tab === 'odds' && !loadErr && (
          <div>
            <MoneyMonthCards entries={entries} month={month} unit={unit} onUnit={setUnit} />
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <button onClick={() => setMonth(shiftMonth(month, -1))} className="px-2.5 py-1 rounded-md border border-[#e4e4e0] text-[13px]">←</button>
                <span className="text-[14px] font-semibold text-[#111110] capitalize min-w-[120px] text-center">{month && monthLabel(month)}</span>
                <button onClick={() => setMonth(shiftMonth(month, 1))} className="px-2.5 py-1 rounded-md border border-[#e4e4e0] text-[13px]">→</button>
              </div>
              <div className="flex items-center gap-2">
                {periodErr ? (
                  <button onClick={reloadPeriod} title={periodErr}
                    className="px-3 py-1.5 rounded-lg text-[12px] font-medium border border-red-200 bg-red-50 text-red-700">
                    статус месяца не загрузился · повторить
                  </button>
                ) : (
                  <button onClick={togglePeriod}
                    className={`px-3 py-1.5 rounded-lg text-[12px] font-medium border ${
                      locked ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-[#e4e4e0] text-[#6b6b66]'}`}>
                    {locked ? '🔒 месяц закрыт' : 'Закрыть месяц'}
                  </button>
                )}
                {!locked && !periodErr && (
                  <button onClick={() => setFundForm(f => f ? null : { name: '', cls: 'fixed' })}
                    className="px-3 py-1.5 rounded-lg bg-[#111110] text-white text-[12px] font-medium">＋ Фонд</button>
                )}
              </div>
            </div>

            {fundForm && (
              <div className="mb-3 bg-white rounded-xl border border-[#e4e4e0] p-3 flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-[180px]">
                  <label className="text-[12px] text-[#9a9a95]">Название фонда · {unit === 'ip' ? 'ИП' : 'ООО'}</label>
                  <input autoFocus value={fundForm.name} onChange={e => setFundForm({ ...fundForm, name: e.target.value })}
                    onKeyDown={e => { if (e.key === 'Enter') addFund() }}
                    className="w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[14px] outline-none focus:border-[#111110]" />
                </div>
                <div>
                  <label className="text-[12px] text-[#9a9a95]">Класс</label>
                  <select value={fundForm.cls} onChange={e => setFundForm({ ...fundForm, cls: e.target.value as 'variable' | 'fixed' | 'fund' })}
                    className="w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[14px] outline-none bg-white">
                    <option value="variable">{CLASS_LABEL.variable}</option>
                    <option value="fixed">{CLASS_LABEL.fixed}</option>
                    <option value="fund">{CLASS_LABEL.fund}</option>
                  </select>
                </div>
                <button onClick={addFund} disabled={fundSaving || !fundForm.name.trim()}
                  className="px-4 py-2 rounded-lg bg-[#111110] text-white text-[13px] font-semibold disabled:opacity-40">
                  {fundSaving ? '…' : 'Добавить'}
                </button>
                <button onClick={() => setFundForm(null)} className="px-3 py-2 rounded-lg border border-[#e4e4e0] text-[13px] text-[#6b6b66]">
                  Отмена
                </button>
              </div>
            )}

            {unitFunds.filter(f => f.fund_class === 'income').map(fundRow)}

            <p className="text-[11px] uppercase tracking-widest text-[#9a9a95] mt-4 mb-1.5">{CLASS_LABEL.variable}</p>
            {unitFunds.filter(f => f.fund_class === 'variable').map(fundRow)}

            <div className="flex justify-between px-3 py-2.5 my-2 border-y border-[#d8d8d3] text-[13px]">
              <span className="font-semibold text-blue-700">Маржа после переменных</span>
              <span className="font-mono font-semibold text-blue-700">{RUB(margin)}{income > 0 && ` · ${Math.round(margin / income * 100)}%`}</span>
            </div>

            <p className="text-[11px] uppercase tracking-widest text-[#9a9a95] mt-4 mb-1.5">{CLASS_LABEL.fixed}</p>
            {unitFunds.filter(f => f.fund_class === 'fixed').map(fundRow)}

            <p className="text-[11px] uppercase tracking-widest text-[#9a9a95] mt-4 mb-1.5">{CLASS_LABEL.fund}</p>
            {unitFunds.filter(f => f.fund_class === 'fund').map(fundRow)}

            <div className="flex justify-between px-3 py-2.5 mt-3 rounded-lg bg-[#111110] text-white text-[13px]">
              <span className="font-semibold">Остаток за месяц</span>
              <span className="font-mono font-semibold">{RUB(income - variable - fixedAndFunds)}</span>
            </div>
            {/* Из чего сложился остаток: сумма трёх блоков выше, но нигде не была названа */}
            <p className="text-[11px] text-[#9a9a95] px-3 mt-1">
              Доходы {RUB(income)} − переменные {RUB(variable)} − постоянные и фонды {RUB(fixedAndFunds)}
            </p>

            {log.length > 0 && (
              <details className="mt-4 bg-white rounded-xl border border-[#e4e4e0] px-4 py-3">
                <summary className="text-[13px] text-[#6b6b66] cursor-pointer">Журнал правок · {log.length}</summary>
                <div className="mt-2 space-y-1">
                  {log.slice(0, 40).map(l => (
                    <div key={l.id} className="flex justify-between text-[12px] text-[#6b6b66]">
                      <span>
                        {l.at.slice(8, 10)}.{l.at.slice(5, 7)} {l.at.slice(11, 16)} · {l.actor ?? '—'} ·{' '}
                        {l.action === 'insert' ? 'добавил' : l.action === 'update' ? 'изменил' : 'удалил'} операцию от {l.entry_date.slice(8, 10)}.{l.entry_date.slice(5, 7)}
                      </span>
                      <span className="font-mono">{RUB(l.amount)}</span>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
        )}

        {tab === 'entry' && !loadErr && (
          <div className="space-y-4">
            <div className="bg-white rounded-xl border border-[#e4e4e0] p-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[12px] text-[#9a9a95]">Дата</label>
                  <input type="date" value={fDate} onChange={e => setFDate(e.target.value)}
                    className="w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[14px] outline-none focus:border-[#111110]" />
                </div>
                <div>
                  <label className="text-[12px] text-[#9a9a95]">Тип</label>
                  <select value={fKind} onChange={e => { setFKind(e.target.value as 'in' | 'out'); setFFund(0); setFSub(0) }}
                    className="w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[14px] outline-none bg-white">
                    <option value="out">Расход</option>
                    <option value="in">Приход</option>
                  </select>
                </div>
                <div>
                  <label className="text-[12px] text-[#9a9a95]">Счёт / касса</label>
                  <select value={fAccount} onChange={e => setFAccount(e.target.value)}
                    className="w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[14px] outline-none bg-white">
                    <option value="">—</option>
                    {accounts.filter(a => a.unit === unit).map(a => <option key={a.id} value={a.name}>{a.name}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-3">
                <div>
                  <label className="text-[12px] text-[#9a9a95]">Контрагент</label>
                  <input value={fCp} onChange={e => setFCp(e.target.value)} onBlur={onCpBlur} placeholder="Вандер, аренда…"
                    className="w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[14px] outline-none focus:border-[#111110]" />
                </div>
                <div>
                  <label className="text-[12px] text-[#9a9a95]">Фонд</label>
                  <select value={fFund} onChange={e => { setFFund(Number(e.target.value)); setFSub(0) }}
                    className="w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[14px] outline-none bg-white">
                    <option value={0}>—</option>
                    {unitFunds.filter(f => (fKind === 'in' ? f.fund_class === 'income' : f.fund_class !== 'income')).map(f =>
                      <option key={f.id} value={f.id}>{f.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[12px] text-[#9a9a95]">Подфонд</label>
                  <select value={fSub} onChange={e => setFSub(Number(e.target.value))}
                    className="w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[14px] outline-none bg-white">
                    <option value={0}>—</option>
                    {subfunds.filter(s => s.fund_id === fFund).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
              </div>
              <div className="flex items-end gap-3 mt-3">
                <div className="flex-1">
                  <label className="text-[12px] text-[#9a9a95]">Сумма, ₽</label>
                  <input value={fAmount} onChange={e => setFAmount(e.target.value)} inputMode="decimal" placeholder="53 245"
                    className="w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[16px] font-mono outline-none focus:border-[#111110]" />
                </div>
                <div className="flex-1">
                  <label className="text-[12px] text-[#9a9a95]">Комментарий</label>
                  <input value={fComment} onChange={e => setFComment(e.target.value)}
                    className="w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[14px] outline-none focus:border-[#111110]" />
                </div>
                <button onClick={saveEntry} disabled={saving}
                  className="px-5 py-2.5 rounded-lg bg-[#111110] text-white text-[14px] font-semibold disabled:opacity-50">
                  {saving ? '…' : 'Записать'}
                </button>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-[#e4e4e0] overflow-hidden">
              <p className="px-4 pt-3 pb-2 text-[13px] font-semibold text-[#111110]">Операции · {month && monthLabel(month)}</p>
              {unitEntries.length > 0 && (
                <div className="px-4 pb-2">
                  <ListFilters value={entryFilters} onChange={setEntryFilters}
                    statuses={[{ value: 'in', label: 'приход' }, { value: 'out', label: 'расход' }]}
                    placeholder="Контрагент, комментарий, фонд"
                    shown={shownEntries.rows.length} total={unitEntries.length} unknown={shownEntries.unknown} />
                </div>
              )}
              {unitEntries.length === 0 && <p className="px-4 pb-4 text-[13px] text-[#9a9a95]">Пока пусто</p>}
              {unitEntries.length > 0 && shownEntries.rows.length === 0 && (
                <p className="px-4 pb-4 text-[13px] text-[#9a9a95]">Под фильтр не подошла ни одна операция месяца</p>
              )}
              {/* Без фильтра список длинный — показываем 25 последних; с фильтром всё, что нашлось. */}
              {(filtersActive(entryFilters) ? shownEntries.rows : shownEntries.rows.slice(0, 25)).map(e => {
                const fund = funds.find(f => f.id === e.fund_id)
                const sub = subfunds.find(s => s.id === e.subfund_id)
                return (
                  <div key={e.id} className="flex items-center justify-between px-4 py-2 border-t border-[#f0f0ee] text-[13px]">
                    <div className="min-w-0">
                      <span className="text-[#9a9a95] mr-2">{e.entry_date.slice(8, 10)}.{e.entry_date.slice(5, 7)}</span>
                      <span className="text-[#111110]">{fund?.name}{sub ? ` → ${sub.name}` : ''}</span>
                      {e.counterparty && <span className="text-[#9a9a95]"> · {e.counterparty}</span>}
                    </div>
                    <span className="flex items-center gap-2 flex-shrink-0 ml-3">
                      {e.attachment_path ? (
                        <a href={`/api/accounting/entry-attachment?id=${e.id}`} target="_blank" rel="noreferrer"
                          className="text-[13px] text-blue-600" title="Открыть вложение">📎</a>
                      ) : (
                        <label className="text-[13px] text-[#c9c9c4] cursor-pointer" title="Приложить скан">
                          📎
                          <input type="file" className="hidden" onChange={ev => {
                            const f = ev.target.files?.[0]
                            if (f) attach(e.id, f)
                          }} />
                        </label>
                      )}
                      <span className={`font-mono ${e.kind === 'in' ? 'text-emerald-700' : 'text-[#111110]'}`}>
                        {e.kind === 'in' ? '+' : '−'}{RUB(Number(e.amount))}
                      </span>
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {tab === 'unposted' && !isBuyer && (
          <UnpostedTab unit={unit} funds={funds} subfunds={subfunds} month={month}
            onPosted={() => { reloadData(); reloadQueue() }} />
        )}
        {tab === 'bank' && !isBuyer && (
          <BankTab unit={unit} funds={funds} subfunds={subfunds}
            onPosted={() => { reloadData(); reloadQueue() }} onRules={() => setTab('rules')} />
        )}
        {tab === 'rules' && !isBuyer && <PostingRulesTab unit={unit} />}
        {tab === 'payroll' && !isBuyer && (
          <PayrollTab unit={unit} month={month} onChanged={reloadData} />
        )}
        {tab === 'taxes' && !isBuyer && (
          <TaxesTab unit={unit} subfunds={subfunds} today={fDate} onPaid={reloadData} />
        )}
        {tab === 'partners' && !isBuyer && (
          <CounterpartiesTab unit={unit} from={`${month.slice(0, 4)}-01-01`} />
        )}
        {tab === 'docs' && !isBuyer && <DocumentsTab />}
        {tab === 'audit' && !isBuyer && <AuditTab today={fDate} onGo={setTab} />}
        {tab === 'finweek' && !isBuyer && <FinweekTab unit={unit} funds={funds} isFin={isFin} myName={myName} showBreakevenLink={['cfo', 'admin', 'ceo'].includes(myRole)} />}
        {tab === 'requests' && <RequestsTab unit={unit} funds={funds} subfunds={subfunds} isFin={isFin} myName={myName} />}
        {tab === 'committee' && !isBuyer && <CommitteeTab unit={unit} funds={funds} subfunds={subfunds} isFin={isFin} myName={myName} myRole={myRole} />}
        {tab === 'notes' && !isBuyer && <NotesTab unit={unit} />}
      </div>
    </div>
  )
}
