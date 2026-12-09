'use client'

// Б9: выписка. Загрузили файл из банка — получили список строк с подсказкой
// фонда (как разносили этого контрагента раньше или из одобренной заявки).
// Строка становится операцией ДДС только после «Провести». Оплату заказа по уверенному
// совпадению (номер счёта и сумма) система проставляет сама сразу после загрузки.

import { useEffect, useRef, useState } from 'react'
import { loadJson, sendOrToast, toast } from '@/lib/toast'
import { rowEffect, searchInvoices, type OpenInvoice } from '@/lib/accounting/bankMatch'
import { applyFilters, EMPTY_FILTERS, filtersActive, type Filters } from '@/lib/accounting/listFilter'
import { ListFilters } from './ListFilters'

type Fund = { id: number; unit: string; fund_class: string; name: string }
type Subfund = { id: number; fund_id: number; name: string }
type Suggest = { fund_id: number; subfund_id: number | null; account: string | null; from: 'история' | 'заявка' } | null
type RowInvoice = { id: number; no: string; payer: string | null; amount: number; orders: number[]; remainder?: number; paid?: number }
type Row = {
  id: number; op_date: string; amount: number; direction: 'in' | 'out'
  counterparty: string | null; purpose: string | null; doc_no: string | null
  status: string; suggest: Suggest; request: { id: number; status: string } | null
  invoice: RowInvoice | null
  applied?: boolean; own?: boolean; loan?: boolean
  order?: { id: number; no: string } | null
  advance?: Advance | null
}
type Advance = {
  id: number; client: string; amount: number; used: number; left: number
  receivedAt: string; appliesFrom: string; orders: { id: number; no: string; amount: number }[]
}
type BankList = { items: Row[]; invoices?: OpenInvoice[]; invoicesError?: string | null; advancesError?: string | null }
type PostAnswer = {
  invoice: { no: string; partial: boolean; rest: number; over: number; replaced: number } | null
  advance?: Advance | null
  voided?: number
  warnings?: string[]
}

const RUB = (n: number) => Math.round(n).toLocaleString('ru-RU') + ' ₽'
const DD = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`

export function BankTab({ unit, funds, subfunds, onPosted }: {
  unit: 'ip' | 'ooo'; funds: Fund[]; subfunds: Subfund[]; onPosted: () => void
}) {
  const [rows, setRows] = useState<Row[]>([])
  const [invoices, setInvoices] = useState<OpenInvoice[]>([])
  const [invoicesError, setInvoicesError] = useState<string | null>(null)
  const [advancesError, setAdvancesError] = useState<string | null>(null)
  // Форма «аванс клиента»: с какой даты запуска заказы списываются с него
  const [advForm, setAdvForm] = useState<{ row: number; from: string } | null>(null)
  const [unadv, setUnadv] = useState<number | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [status, setStatus] = useState<'new' | 'posted' | 'skipped'>('new')
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)
  const [busy, setBusy] = useState<number | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [draft, setDraft] = useState<Record<number, { fund: number; sub: number }>>({})
  // Ручной выбор счёта: undefined — как подобрал сервер, null — «без счёта»
  const [chosen, setChosen] = useState<Record<number, OpenInvoice | null>>({})
  const [picker, setPicker] = useState<{ row: number; q: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS)

  useEffect(() => {
    let alive = true
    loadJson<BankList>(`/api/accounting/bank?unit=${unit}&status=${status}`).then(res => {
      if (!alive) return
      if (res.error !== null) setLoadError(res.error)
      else {
        setRows(res.data.items)
        setInvoices(res.data.invoices ?? [])
        setInvoicesError(res.data.invoicesError ?? null)
        setAdvancesError(res.data.advancesError ?? null)
        setLoadError(null)
      }
      setLoading(false)
    })
    return () => { alive = false }
  }, [unit, status, tick])

  const reload = () => { setLoading(true); setTick(t => t + 1) }
  const switchStatus = (k: typeof status) => { if (k !== status) { setLoading(true); setStatus(k) } }

  // Оплаты заказов по уверенным совпадениям — пачками, пока сервер говорит «ещё».
  async function autoPay(): Promise<string> {
    let applied = 0, failed = 0
    for (let i = 0; i < 10; i++) {
      const r = await fetch('/api/accounting/bank/auto', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ unit }),
      }).catch(() => null)
      const j = r ? await r.json().catch(() => ({})) : {}
      if (!r?.ok) return ` · ⚠️ оплаты не проставлены: ${j.error ?? (r ? `ошибка ${r.status}` : 'сервер не ответил')}`
      applied += j.applied?.length ?? 0
      failed += j.failed?.length ?? 0
      if (!j.more) break
    }
    return applied || failed
      ? ` · оплата заказа проставлена по ${applied} строкам${failed ? `, не вышло по ${failed}` : ''}`
      : ''
  }

  async function upload(file: File) {
    setErr(null); setMsg('Читаю выписку…')
    const body = new FormData()
    body.append('file', file)
    body.append('unit', unit)
    // Канал до сервера после простоя просыпается секунды (прокси в РФ): 504 или обрыв —
    // повторяем один раз. Повторная загрузка дублей не создаёт.
    let r = await fetch('/api/accounting/bank', { method: 'POST', body }).catch(() => null)
    if (!r || r.status === 504 || r.status === 502) {
      setMsg('Сервер отвечает медленно — повторяю…')
      r = await fetch('/api/accounting/bank', { method: 'POST', body }).catch(() => null)
    }
    const j = r ? await r.json().catch(() => ({})) : {}
    if (!r || !r.ok) { setErr(r ? (j.error ?? `Не разобралось (${r.status})`) : 'Сервер не ответил — проверьте связь'); setMsg(null); return }
    const fmt = j.format === '1c' ? '1С-обмен' : /\.xlsx?$/i.test(file.name) ? 'Лист Excel' : 'CSV'
    if (j.empty) {
      const rec = j.reconcile
      setMsg(`${fmt}: движений за день нет${rec?.closing != null ? ` · остаток на счёте ${RUB(rec.closing)}` : ''}`)
    } else {
      let m = `${fmt}: строк ${j.parsed}, новых ${j.added}, уже было ${j.duplicates}`
      const rec = j.reconcile
      if (rec) {
        m += rec.ok
          ? ` · сошлось с итогами банка (приход ${RUB(rec.bankIn)}, расход ${RUB(rec.bankOut)})`
          : ` · ⚠️ расходится с банком: у нас приход ${RUB(rec.parsedIn)}/расход ${RUB(rec.parsedOut)}, банк ${RUB(rec.bankIn)}/${RUB(rec.bankOut)}`
      }
      setMsg(m + ' · проставляю оплаты…')
      setMsg(m + await autoPay())
    }
    reload()
  }

  async function act(id: number, body: Record<string, unknown>, failTitle: string) {
    setBusy(id)
    const r = await sendOrToast(failTitle, '/api/accounting/bank', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...body }),
    })
    setBusy(null)
    if (!r) return
    const j = await r.json().catch(() => ({})) as PostAnswer
    if (body.action === 'post') {
      const inv = j.invoice
      toast.success(inv
        ? inv.partial ? `Проведено: частичная оплата счёта № ${inv.no}, останется ${RUB(inv.rest)}` : `Проведено, счёт № ${inv.no} оплачен`
        : 'Проведено', {
        detail: inv?.replaced ? 'Ручная отметка «Оплачен» по счёту заменена платежом из выписки' : undefined,
      })
      for (const w of j.warnings ?? []) toast.info(w)
      setChosen(p => { const n = { ...p }; delete n[id]; return n })
    }
    if (body.action === 'apply') {
      const inv = j.invoice
      toast.success(inv ? `Оплата проставлена: ${inv.partial ? `частично, останется ${RUB(inv.rest)}` : 'закрыто'}` : 'Оплата проставлена', {
        detail: 'Заказ в «Заказах B2B» — «Оплачен · банк». Строку осталось провести в ДДС.',
      })
      for (const w of j.warnings ?? []) toast.info(w)
      setChosen(p => { const n = { ...p }; delete n[id]; return n })
    }
    if (body.action === 'advance') {
      const a = j.advance
      toast.success(a ? `Аванс ${a.client}: списано ${RUB(a.used)} на заказов ${a.orders.length}, остаток ${RUB(a.left)}` : 'Аванс записан', {
        detail: 'Заказы — «Оплачен · аванс» в «Заказах B2B»; новые запуски клиента спишутся сами. Строку осталось провести в ДДС.',
      })
      for (const w of j.warnings ?? []) toast.info(w)
      setAdvForm(null)
    }
    if (body.action === 'unadvance') {
      toast.success('Аванс отменён', { detail: `Снято списаний: ${j.voided ?? 0} — эти заказы снова ждут оплату` })
      setUnadv(null)
    }
    reload(); onPosted()
  }

  const invoiceOf = (r: Row): (RowInvoice & { manual: boolean }) | null => {
    if (r.id in chosen) { const c = chosen[r.id]; return c ? { ...c, manual: true } : null }
    return r.invoice ? { ...r.invoice, manual: false } : null
  }

  // Фильтр по строкам выписки: контрагент/назначение/номер документа, сумма, дата операции,
  // приход-расход. Табы «Новые / Проведённые / Пропущенные» остаются выбором набора.
  const shownRows = applyFilters(rows, filters, r => ({
    text: [r.counterparty, r.purpose, r.doc_no, r.invoice?.no, r.order?.no],
    amount: r.amount,
    status: r.direction,
    date: r.op_date,
  }))

  const pick = (r: Row) => draft[r.id] ?? {
    fund: r.suggest?.fund_id ?? 0,
    sub: r.suggest?.subfund_id ?? 0,
  }

  return (
    <div className="space-y-3">
      <div className="bg-white rounded-xl border border-[#e4e4e0] p-4">
        <p className="text-[13px] text-[#111110] font-medium">Загрузить выписку · {unit === 'ip' ? 'ИП' : 'ООО'}</p>
        <p className="text-[12px] text-[#9a9a95] mt-0.5">
          Файл из банка: лист Excel (.xlsx), 1С-обмен (.txt) или выгрузка CSV. Повторная загрузка того же периода дубли не создаст.
        </p>
        <input ref={fileRef} type="file" accept=".xlsx,.xls,.txt,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/plain,text/csv" className="hidden"
          onChange={e => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = '' }} />
        <button onClick={() => fileRef.current?.click()}
          className="mt-3 px-4 py-2 rounded-lg bg-[#111110] text-white text-[13px] font-semibold">
          Выбрать файл
        </button>
        {msg && <p className="text-[12px] text-[#6b6b66] mt-2">{msg}</p>}
        {err && <p className="text-[12px] text-red-600 mt-2">{err}</p>}
      </div>

      <div className="flex bg-[#f0f0ec] rounded-[10px] p-[3px] w-fit">
        {([['new', 'Новые'], ['posted', 'Проведённые'], ['skipped', 'Пропущенные']] as const).map(([k, label]) => (
          <button key={k} onClick={() => switchStatus(k)}
            className={`px-3.5 py-1.5 rounded-lg text-[13px] font-medium ${status === k ? 'bg-white shadow-sm text-[#111110]' : 'text-[#6b6b66]'}`}>
            {label}
          </button>
        ))}
      </div>

      {loadError && (
        <div className="px-3 py-2 rounded-lg bg-red-50 text-red-700 text-[13px] flex items-center justify-between gap-3">
          <span>Выписка не загрузилась: {loadError}</span>
          <button onClick={reload} className="underline flex-shrink-0">повторить</button>
        </div>
      )}
      {advancesError && (
        <p className="px-3 py-2 rounded-lg bg-amber-50 text-amber-800 text-[13px]">
          Авансы не загрузились ({advancesError}) — строки-авансы сейчас не помечены, не проставляйте по ним оплату.
        </p>
      )}
      {status === 'new' && invoicesError && (
        <p className="px-3 py-2 rounded-lg bg-amber-50 text-amber-800 text-[13px]">
          Счета не загрузились ({invoicesError}) — подбор и выбор счёта сейчас недоступны, приход можно провести без счёта.
        </p>
      )}

      {!loading && !loadError && rows.length > 0 && (
        <ListFilters value={filters} onChange={setFilters}
          statuses={[{ value: 'in', label: 'приход' }, { value: 'out', label: 'расход' }]}
          placeholder="Контрагент, назначение, № документа, № счёта"
          shown={shownRows.rows.length} total={rows.length} unknown={shownRows.unknown} />
      )}

      {loading && <p className="text-[13px] text-[#9a9a95] py-6 text-center">Загрузка…</p>}
      {!loading && !loadError && rows.length === 0 && (
        <div className="bg-white rounded-xl border border-[#e4e4e0] px-4 py-8 text-center text-[13px] text-[#9a9a95]">
          {status === 'new' ? 'Нечего разносить — загрузите выписку' : 'Пусто'}
        </div>
      )}

      {!loading && filtersActive(filters) && shownRows.rows.length === 0 && rows.length > 0 && (
        <div className="bg-white rounded-xl border border-[#e4e4e0] px-4 py-8 text-center text-[13px] text-[#9a9a95]">
          Под фильтр не подошла ни одна строка выписки
        </div>
      )}

      {shownRows.rows.map(r => {
        const d = pick(r)
        const unitFunds = funds.filter(f => f.unit === unit && (r.direction === 'in' ? f.fund_class === 'income' : f.fund_class !== 'income'))
        const inv = r.direction === 'in' ? invoiceOf(r) : null
        const eff = inv && inv.remainder != null ? rowEffect(inv.remainder, r.amount) : null
        const open = picker?.row === r.id
        return (
          <div key={r.id} className="bg-white rounded-xl border border-[#e4e4e0] p-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[14px] text-[#111110] font-medium truncate">{r.counterparty ?? 'Без контрагента'}</p>
                <p className="text-[12px] text-[#9a9a95] mt-0.5">
                  {DD(r.op_date)}{r.doc_no ? ` · док. ${r.doc_no}` : ''}
                  {r.request ? ' · есть заявка' : ''}
                  {r.suggest ? ` · фонд из: ${r.suggest.from}` : ''}
                </p>
                {r.purpose && <p className="text-[12px] text-[#6b6b66] mt-1 line-clamp-2">{r.purpose}</p>}
              </div>
              <span className={`text-[15px] font-mono font-semibold flex-shrink-0 ${r.direction === 'in' ? 'text-emerald-700' : 'text-[#111110]'}`}>
                {r.direction === 'in' ? '+' : '−'}{RUB(r.amount)}
              </span>
            </div>

            {r.direction === 'in' && (r.own || r.loan) && (
              <p className="mt-2 text-[12px] text-[#6b6b66]">
                {r.own ? 'Свой перевод ИП ↔ ООО — не выручка, счёта у него нет' : 'Заём — не выручка, счёта у него нет'}
              </p>
            )}
            {r.direction === 'in' && r.advance && (
              <div className="mt-2 rounded-lg bg-[#f5f5f3] px-2.5 py-2 text-[12px]">
                <p className="text-[#111110]">
                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 mr-1.5">аванс</span>
                  {r.advance.client} · списано {RUB(r.advance.used)} · <span className="font-semibold">остаток {RUB(r.advance.left)}</span>
                </p>
                <p className="text-[#9a9a95] mt-0.5">
                  С аванса оплачиваются заказы, запущенные с {DD(r.advance.appliesFrom)}.{r.advance.appliesFrom.slice(0, 4)}, по порядку запуска
                </p>
                {r.advance.orders.length > 0 && (
                  <p className="text-[#6b6b66] mt-1">
                    {r.advance.orders.map(o => `${o.no} — ${RUB(o.amount)}`).join(' · ')}
                  </p>
                )}
                {unadv === r.id ? (
                  <span className="mt-1.5 inline-flex gap-2">
                    <button onClick={() => act(r.id, { action: 'unadvance', advance_id: r.advance!.id }, 'Аванс не отменён')} disabled={busy === r.id}
                      className="text-red-700 underline">снять все списания и отменить аванс</button>
                    <button onClick={() => setUnadv(null)} className="text-[#6b6b66] underline">не надо</button>
                  </span>
                ) : (
                  <button onClick={() => setUnadv(r.id)} className="mt-1.5 text-[#6b6b66] underline">отменить аванс</button>
                )}
              </div>
            )}
            {r.direction === 'in' && !r.own && !r.loan && !r.advance && (
              <div className="mt-2 text-[12px] flex flex-wrap items-center gap-x-2 gap-y-1">
                {r.applied && status === 'new' && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">✓ оплата заказа проставлена по выписке — осталось провести в ДДС</span>
                )}
                {inv ? (
                  <>
                    <span className="text-[#111110]">
                      Счёт № {inv.no}{inv.payer ? `, ${inv.payer}` : ''}{inv.orders.length > 1 ? ` (заказов ${inv.orders.length})` : ''}
                      {inv.remainder != null && inv.remainder < inv.amount - 0.5 ? ` · остаток ${RUB(inv.remainder)} из ${RUB(inv.amount)}` : ` · ${RUB(inv.amount)}`}
                    </span>
                    {status === 'new' && !r.applied && <span className="text-[#9a9a95]">{inv.manual ? 'выбран вручную' : 'подобран по ИНН/номеру/сумме'}</span>}
                    {status === 'new' && !r.applied && eff && (
                      eff.partial
                        ? <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800">частичная оплата — останется {RUB(eff.rest)}</span>
                        : eff.over > 0
                          ? <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800">переплата {RUB(eff.over)}</span>
                          : <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">закроет счёт</span>
                    )}
                  </>
                ) : r.order ? (
                  <span className="text-[#111110]">Заказ {r.order.no} — счёта в приложении нет</span>
                ) : status === 'new' ? (
                  <span className="text-[#9a9a95]">счёт не подобран — проведём как обычный приход</span>
                ) : null}
                {status === 'new' && !invoicesError && !r.applied && (
                  <>
                    <button onClick={() => setPicker(open ? null : { row: r.id, q: '' })} className="text-[#111110] underline">
                      {inv ? 'другой счёт' : 'выбрать счёт'}
                    </button>
                    {inv && (
                      <button onClick={() => { setChosen(p => ({ ...p, [r.id]: null })); setPicker(null) }} className="text-[#6b6b66] underline">
                        без счёта
                      </button>
                    )}
                    {inv && (
                      <button onClick={() => act(r.id, { action: 'apply', invoice_id: inv.id }, 'Оплата не проставлена')} disabled={busy === r.id}
                        className="text-[#111110] underline">
                        проставить оплату без ДДС
                      </button>
                    )}
                    {!advancesError && (
                      <button onClick={() => setAdvForm(advForm?.row === r.id ? null : { row: r.id, from: r.op_date.slice(0, 10) })}
                        className="text-[#111110] underline">
                        аванс клиента
                      </button>
                    )}
                  </>
                )}
              </div>
            )}

            {advForm?.row === r.id && (
              <div className="mt-2 rounded-lg border border-[#e4e4e0] bg-[#f5f5f3] p-2.5 text-[12px] flex flex-wrap items-center gap-2">
                <span className="text-[#6b6b66]">Клиент — по ИНН плательщика. Списывать с заказов, запущенных с</span>
                <input type="date" value={advForm.from} onChange={e => setAdvForm({ row: r.id, from: e.target.value })}
                  className="border border-[#e4e4e0] rounded-lg px-2 py-1 bg-white text-[13px]" />
                <button onClick={() => act(r.id, { action: 'advance', applies_from: advForm.from }, 'Аванс не записан')}
                  disabled={busy === r.id || !advForm.from}
                  className="px-3 py-1 rounded-lg bg-[#111110] text-white font-semibold disabled:opacity-40">
                  Записать аванс
                </button>
                <button onClick={() => setAdvForm(null)} className="text-[#6b6b66] underline">отмена</button>
              </div>
            )}

            {open && (
              <div className="mt-2 rounded-lg border border-[#e4e4e0] bg-[#f5f5f3] p-2">
                <input autoFocus value={picker.q} onChange={e => setPicker({ row: r.id, q: e.target.value })}
                  placeholder="номер счёта, плательщик, ИНН или сумма"
                  className="w-full border border-[#e4e4e0] rounded-lg px-2.5 py-1.5 text-[13px] bg-white" />
                <div className="mt-1.5 space-y-1 max-h-64 overflow-y-auto">
                  {searchInvoices(invoices, picker.q, r.amount).map(i => (
                    <button key={i.id} onClick={() => { setChosen(p => ({ ...p, [r.id]: i })); setPicker(null) }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg bg-white border border-[#e4e4e0] hover:border-[#111110] text-[12px]">
                      <span className="font-medium text-[#111110]">№ {i.no}</span>
                      <span className="text-[#6b6b66]"> · {i.payer ?? 'плательщик не указан'}</span>
                      <span className="float-right font-mono text-[#111110]">
                        {RUB(i.remainder)}{i.paid > 0 ? <span className="text-[#9a9a95]"> из {RUB(i.amount)}</span> : null}
                      </span>
                    </button>
                  ))}
                  {searchInvoices(invoices, picker.q, r.amount).length === 0 && (
                    <p className="text-[12px] text-[#9a9a95] px-1 py-2">Неоплаченных счетов по запросу нет</p>
                  )}
                </div>
              </div>
            )}

            {status === 'new' && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <select value={d.fund} onChange={e => setDraft(p => ({ ...p, [r.id]: { ...pick(r), fund: Number(e.target.value), sub: 0 } }))}
                  className="border border-[#e4e4e0] rounded-lg px-2.5 py-1.5 text-[13px] bg-white">
                  <option value={0}>фонд…</option>
                  {unitFunds.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
                <select value={d.sub} onChange={e => setDraft(p => ({ ...p, [r.id]: { ...pick(r), sub: Number(e.target.value) } }))}
                  className="border border-[#e4e4e0] rounded-lg px-2.5 py-1.5 text-[13px] bg-white">
                  <option value={0}>подфонд…</option>
                  {subfunds.filter(s => s.fund_id === d.fund).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <button onClick={() => act(r.id, {
                  action: 'post', fund_id: d.fund, subfund_id: d.sub,
                  request_id: r.request?.id, invoice_id: inv?.id,
                }, 'Строка не проведена')}
                  disabled={busy === r.id || !d.fund}
                  className="px-4 py-1.5 rounded-lg bg-[#111110] text-white text-[13px] font-semibold disabled:opacity-40">
                  {busy === r.id ? '…'
                    : r.request ? 'Провести и закрыть заявку'
                    : r.applied ? 'Провести в ДДС'
                    : inv ? (eff?.partial ? 'Провести как частичную оплату' : 'Провести и закрыть счёт')
                    : 'Провести'}
                </button>
                <button onClick={() => act(r.id, { action: 'skip' }, 'Строка не пропущена')} disabled={busy === r.id}
                  className="px-3 py-1.5 rounded-lg border border-[#e4e4e0] text-[13px] text-[#6b6b66] disabled:opacity-50">
                  пропустить
                </button>
              </div>
            )}
            {status === 'skipped' && (
              <button onClick={() => act(r.id, { action: 'unskip' }, 'Строка не возвращена')} disabled={busy === r.id}
                className="mt-3 px-3 py-1.5 rounded-lg border border-[#e4e4e0] text-[13px] disabled:opacity-50">
                вернуть в работу
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
