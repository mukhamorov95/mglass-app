'use client'

import { useCrmRefresh } from '@/lib/crm/useCrmRefresh'

import { useRef, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { B2B_SOURCES, sourceLabel } from '@/lib/types'
import {
  INQUIRY_STATUSES, ANSWER_SLA_MIN, inquiryTitle, minutesBetween, durationLabel, isOverdue,
  type Inquiry, type InquiryStatus,
} from '@/lib/b2b/inquiries'
import { storedTriage, triageLine, tierRank, TIER_LABEL } from '@/lib/b2b/inquiryTriage'
import { EDGE_LABEL, withDefaults, type QuoteResult, type QuoteSpec } from '@/lib/b2b/quoteSpec'
import { loadJson, sendOrToast, toast } from '@/lib/toast'
import type { FoundOrder } from '@/lib/b2b/findOrders'

// Учёт входящих заявок. Переписка — в чате Авито; здесь кто, что хочет, статус и как быстро
// ответили. Новая заявка без ответа дольше 30 минут подсвечена: от этого зависит уровень
// сервиса на Авито.

// Путь заявки одним рядом (этап В5): Новая → Ответили → Посчитали → Заказ / Отказ.
// Ряд показывает ВСЕ ступени, в том числе пустые: собранный только из непустых, он
// скрывает путь целиком и читается как «других состояний не бывает».
type Filter = 'all' | InquiryStatus

type Thresholds = { batchFrom: number; largeFrom: number; isStarter: boolean }

const EMPTY_FORM = { source: 'avito', contact_name: '', company: '', phone: '', chat_url: '', listing: '', request: '' }
const input = 'w-full bg-[#f8f8f7] border border-[#e4e4e0] rounded-lg px-3 py-2 text-[13px] text-[#111110] outline-none focus:border-[#111110]'
const label = 'block text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest mb-1'

const statusMeta = (s: string) => INQUIRY_STATUSES.find(x => x.value === s) ?? INQUIRY_STATUSES[0]

export default function InquiriesClient() {
  const [filter, setFilter] = useState<Filter>('new')
  const [rows, setRows] = useState<Inquiry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [busy, setBusy] = useState<number | null>(null)
  const [lostFor, setLostFor] = useState<number | null>(null)
  const [lostReason, setLostReason] = useState('')
  // «Заказ»: заявку привязываем к заказу B2B, иначе по объявлению не видно, сколько оно принесло.
  const [orderFor, setOrderFor] = useState<number | null>(null)
  const [orderQ, setOrderQ] = useState('')
  const [found, setFound] = useState<FoundOrder[] | null>(null)
  const [finding, setFinding] = useState(false)
  const [now, setNow] = useState('')
  const [thresholds, setThresholds] = useState<Thresholds | null>(null)
  const [canEditThresholds, setCanEditThresholds] = useState(false)

  // Грузим весь поток разом: счётчик у каждой ступени должен быть честным, в том числе
  // нулевым, а ступеней всего пять. Фильтр переключает показ, а не запрос.
  const request = useRef(0)
  const load = useCallback(async () => {
    const seq = ++request.current
    const r = await loadJson<{ inquiries: Inquiry[]; thresholds: Thresholds; canEditThresholds: boolean }>(
      '/api/b2b/inquiries?status=all')
    if (seq !== request.current) return
    setLoading(false)
    if (r.error !== null) { setError('Не удалось обновить заявки.'); return }
    setRows(r.data.inquiries)
    setThresholds(r.data?.thresholds ?? null)
    setCanEditThresholds(!!r.data?.canEditThresholds)
    setError(r.error)
    setNow(new Date().toISOString())
  }, [])

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load() }, [load])

  useCrmRefresh(load, loading || saving || !!busy || showForm || !!lostFor || !!orderFor, 60_000)

  // Возраст новых заявок тикает раз в минуту, без перезагрузки списка.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date().toISOString()), 60_000)
    return () => clearInterval(t)
  }, [])

  // Просчёт заявки (этап С4): показывается менеджеру, клиенту ничего не уходит.
  const [quoting, setQuoting] = useState<number | null>(null)
  const [quotes, setQuotes] = useState<Record<number, QuoteView>>({})

  async function runQuote(id: number, selections: Record<number, number> = {}) {
    setQuoting(id)
    const r = await sendOrToast('Просчёт не получился', '/api/b2b/inquiries/quote', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, selections }),
    })
    setQuoting(null)
    if (!r) return
    const j = await r.json().catch(() => null) as QuoteView | null
    if (j) { setQuotes(prev => ({ ...prev, [id]: j })); if (Object.keys(selections).length) await load() }
  }

  async function create() {
    setSaving(true)
    const r = await sendOrToast('Заявка не сохранена', '/api/b2b/inquiries', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form),
    })
    setSaving(false)
    if (!r) return
    toast.success('Заявка добавлена')
    setForm(EMPTY_FORM)
    setShowForm(false)
    if (filter !== 'new' && filter !== 'all') setFilter('new')
    load()
  }

  async function patch(id: number, body: Record<string, unknown>, ok: string) {
    request.current++
    setBusy(id)
    const r = await sendOrToast('Не получилось', '/api/b2b/inquiries', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...body }),
    })
    setBusy(null)
    if (!r) return null
    const j = await r.json().catch(() => null) as { inquiry?: Inquiry; clientId?: number; linked?: boolean } | null
    if (j?.inquiry) setRows(prev => prev.map(x => x.id === id ? j.inquiry! : x))
    toast.success(ok)
    return j
  }

  const setStatus = (i: Inquiry, s: InquiryStatus, reason?: string) =>
    patch(i.id, { action: 'status', status: s, lost_reason: reason ?? null }, `${inquiryTitle(i)}: ${statusMeta(s).label.toLowerCase()}`)

  async function findOrder() {
    setFinding(true)
    const r = await loadJson<{ found: FoundOrder[] }>(`/api/b2b-orders/find?q=${encodeURIComponent(orderQ.trim())}`)
    setFinding(false)
    if (r.error) { toast.error(r.error); return }
    setFound(r.data?.found ?? [])
  }

  async function linkOrder(i: Inquiry, o: FoundOrder) {
    const j = await patch(i.id, { action: 'order', order_id: o.id }, `${inquiryTitle(i)}: заказ №${o.no}`)
    if (j) { setOrderFor(null); setFound(null) }
  }

  const openOrder = (id: number) => { setOrderFor(id); setOrderQ(''); setFound(null); setLostFor(null) }

  async function convert(i: Inquiry) {
    const j = await patch(i.id, { action: 'convert' }, 'Карточка клиента готова')
    if (j?.linked) toast.info('Клиент с таким названием уже был — заявка привязана к нему')
  }

  const newCount = rows.filter(r => r.status === 'new').length
  const overdue = now ? rows.filter(r => isOverdue(r, now)).length : 0
  const countOf = (s: InquiryStatus) => rows.filter(r => r.status === s).length

  // Сверху те, кто ждёт ответа; внутри — крупное выше партии. Иначе заказ на сотни штук
  // лежит внизу списка просто потому, что пришёл раньше.
  const visible = useMemo(() => {
    const list = filter === 'all' ? rows : rows.filter(r => r.status === filter)
    const waiting = (x: Inquiry) => x.status === 'new' ? 1 : 0
    return [...list].sort((a, b) =>
      waiting(b) - waiting(a)
      || tierRank(storedTriage(b)?.tier ?? null) - tierRank(storedTriage(a)?.tier ?? null)
      || (a.created_at < b.created_at ? 1 : -1))
  }, [rows, filter])

  return (
    <div className="min-h-screen bg-[#f5f5f3]">
      <div className="max-w-[900px] mx-auto px-4 py-5">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h1 className="text-[16px] font-semibold text-[#111110] tracking-tight">Входящие заявки</h1>
            <p className="text-[12px] text-[#8a8a85] mt-0.5">
              Авито и другие каналы. Переписка — в чате Авито, первый ответ — за {ANSWER_SLA_MIN} минут.
              {newCount > 0 && <span className="ml-1.5 font-semibold text-[#111110]">Без ответа: {newCount}.</span>}
              {overdue > 0 && <span className="ml-1.5 font-semibold text-red-600">Дольше {ANSWER_SLA_MIN} мин: {overdue}.</span>}
            </p>
          </div>
          <button onClick={() => setShowForm(s => !s)}
            className="shrink-0 text-[12px] font-semibold text-white bg-[#111110] px-3 py-1.5 rounded-lg hover:bg-[#2a2a28]">
            {showForm ? 'Скрыть' : '+ Заявка'}
          </button>
        </div>

        <NotifyPanel />

        {showForm && (
          <div className="bg-white border border-[#e4e4e0] rounded-xl p-4 mb-4 grid gap-3 sm:grid-cols-2">
            <div>
              <label className={label}>Откуда</label>
              <select className={input} value={form.source} onChange={e => setForm(f => ({ ...f, source: e.target.value }))}>
                {B2B_SOURCES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
            <div>
              <label className={label}>Ссылка на чат</label>
              <input className={input} placeholder="https://www.avito.ru/profile/messenger/…" value={form.chat_url}
                onChange={e => setForm(f => ({ ...f, chat_url: e.target.value }))} />
            </div>
            <div>
              <label className={label}>Кто</label>
              <input className={input} placeholder="Имя на Авито" value={form.contact_name}
                onChange={e => setForm(f => ({ ...f, contact_name: e.target.value }))} />
            </div>
            <div>
              <label className={label}>Компания</label>
              <input className={input} placeholder="если назвали" value={form.company}
                onChange={e => setForm(f => ({ ...f, company: e.target.value }))} />
            </div>
            <div>
              <label className={label}>Телефон</label>
              <input className={input} inputMode="tel" placeholder="если дали" value={form.phone}
                onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} />
            </div>
            <div>
              <label className={label}>Объявление</label>
              <input className={input} placeholder="Зеркало на заказ по вашим размерам" value={form.listing}
                onChange={e => setForm(f => ({ ...f, listing: e.target.value }))} />
            </div>
            <div className="sm:col-span-2">
              <label className={label}>Что хочет</label>
              <textarea rows={3} className={`${input} resize-y`} placeholder="Размеры, толщина, количество, срок" value={form.request}
                onChange={e => setForm(f => ({ ...f, request: e.target.value }))} />
            </div>
            <div className="sm:col-span-2 flex justify-end">
              <button onClick={create}
                disabled={saving || !(form.contact_name.trim() || form.company.trim() || form.phone.trim() || form.chat_url.trim())}
                className="text-[13px] font-semibold text-white bg-[#111110] px-4 py-2 rounded-lg hover:bg-[#2a2a28] disabled:opacity-40">
                {saving ? 'Сохраняю…' : 'Сохранить заявку'}
              </button>
            </div>
          </div>
        )}

        <div className="flex gap-1 mb-3 flex-wrap items-center">
          {INQUIRY_STATUSES.map((st, n) => (
            <div key={st.value} className="flex items-center gap-1">
              {n > 0 && <span className="text-[11px] text-[#c4c4bf]">{n === 4 ? '/' : '→'}</span>}
              <button onClick={() => setFilter(st.value)}
                className={`text-[12px] px-3 py-1 rounded-full border ${filter === st.value ? 'bg-[#111110] text-white border-[#111110]' : 'bg-white text-[#6b6b66] border-[#e4e4e0] hover:text-[#111110]'}`}>
                {st.label} <span className={filter === st.value ? 'opacity-70' : 'text-[#9a9a95]'}>{countOf(st.value)}</span>
              </button>
            </div>
          ))}
          <button onClick={() => setFilter('all')}
            className={`ml-2 text-[12px] px-3 py-1 rounded-full border ${filter === 'all' ? 'bg-[#111110] text-white border-[#111110]' : 'bg-white text-[#6b6b66] border-[#e4e4e0] hover:text-[#111110]'}`}>
            Все {rows.length}
          </button>
        </div>

        {thresholds && (
          <ThresholdsPanel t={thresholds} canEdit={canEditThresholds} onSaved={setThresholds} />
        )}

        {error && <div className="bg-red-50 border border-red-200 text-red-700 text-[13px] rounded-xl px-4 py-3 mb-3" role="alert">{error} <button className="font-semibold underline" onClick={() => void load()}>Повторить</button></div>}
        {loading ? (
          <div className="text-[13px] text-[#9a9a95] px-1 py-6">Загружаю…</div>
        ) : visible.length === 0 && !error ? (
          <div className="bg-white border border-[#e4e4e0] rounded-xl px-5 py-6 text-[13px] text-[#6b6b66]">
            {filter === 'new' ? 'Новых заявок нет. Почта и Авито проверяются автоматически.' : 'На этой ступени пока пусто.'}
          </div>
        ) : (
          <div className="grid gap-2">
            {visible.map(i => {
              const st = statusMeta(i.status)
              const tr = storedTriage(i)
              const late = now ? isOverdue(i, now) : false
              const age = now ? durationLabel(minutesBetween(i.created_at, now)) : ''
              return (
                <div key={i.id} className={`bg-white border rounded-xl px-4 py-3 ${late ? 'border-red-300' : 'border-[#e4e4e0]'}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${st.color}`}>{st.label}</span>
                        <span className="text-[14px] font-semibold text-[#111110]">{inquiryTitle(i)}</span>
                        {i.company && i.contact_name && <span className="text-[12px] text-[#6b6b66]">{i.contact_name}</span>}
                      </div>
                      <p className="text-[11px] text-[#8a8a85] mt-1">
                        {sourceLabel(i.source)}{i.listing ? ` · ${i.listing}` : ''}
                        {i.status === 'new'
                          ? <span className={late ? 'text-red-600 font-semibold' : ''}> · ждёт ответа {age}</span>
                          : i.answered_at && <span> · ответ за {durationLabel(minutesBetween(i.created_at, i.answered_at))}</span>}
                        {i.status === 'lost' && i.lost_reason && <span> · {i.lost_reason}</span>}
                      </p>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      {i.chat_url && (
                        <a href={i.chat_url} target="_blank" rel="noopener noreferrer"
                          className="text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-[#e4e4e0] text-[#111110] hover:bg-[#f8f8f7]">{i.listing === 'Яндекс Почта' ? 'Почта' : 'Чат'}</a>
                      )}
                      {i.phone && (
                        <a href={`tel:${i.phone.replace(/[^\d+]/g, '')}`}
                          className="text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-[#e4e4e0] text-[#111110] hover:bg-[#f8f8f7]">Звонок</a>
                      )}
                    </div>
                  </div>
                  {tr && (
                    <p className={`text-[12px] mt-1.5 font-medium ${tr.tier === 'large' ? 'text-emerald-700' : tr.tier === 'batch' ? 'text-[#111110]' : 'text-[#6b6b66]'}`}>
                      {triageLine(tr)}
                    </p>
                  )}
                  {i.request && <p className="text-[13px] text-[#111110] mt-2 whitespace-pre-line line-clamp-4">{i.request}</p>}

                  {!!i.messages?.length && <details className="my-2 text-sm"><summary className="cursor-pointer">Переписка Авито · {i.messages.length}</summary>
                    {i.messages.map((m,n)=><p key={n} className="mt-2 whitespace-pre-wrap break-words"><b>{m.direction==='in'?'Клиент':'GLASMEN'}</b> · {new Date(m.sent_at).toLocaleString('ru-RU')}<br/>{m.body}</p>)}
                  </details>}
                  {i.ivan_quote_id && <Link href={`/b2b-quotes/${i.ivan_quote_id}/kp`} className="text-sm underline">Смета Ивана · открыть черновик КП №{i.ivan_quote_id}</Link>}
                  {!!i.ivan_questions?.length && <div className="mt-2 text-sm">
                    <p>Иван уточняет: {i.ivan_questions.join(' ')}</p>
                    <form onSubmit={async e => {
                      e.preventDefault()
                      const form = e.currentTarget
                      const answer = String(new FormData(form).get('clarification') ?? '').trim()
                      if (answer && await patch(i.id, { action: 'clarify', answer, original: i.request }, 'Уточнение передано Ивану')) form.reset()
                    }}>
                      <input name="clarification" required maxLength={1000} placeholder="Ответ по заявке" className={input}/>
                      <button disabled={busy === i.id} className="underline">Передать уточнение</button>
                    </form>
                  </div>}
                  <div className="flex gap-1.5 mt-3 flex-wrap items-center">
                    {i.status === 'new' && <Act onClick={() => setStatus(i, 'answered')} disabled={busy === i.id} dark>Ответил</Act>}
                    {(i.status === 'new' || i.status === 'answered') && <Act onClick={() => setStatus(i, 'quoted')} disabled={busy === i.id}>Посчитал</Act>}
                    {i.request && <Act onClick={() => runQuote(i.id)} disabled={quoting === i.id}>
                      {quoting === i.id ? 'Считаю…' : quotes[i.id] ? 'Пересчитать' : 'Просчитать'}
                    </Act>}
                    {i.status !== 'won' && i.status !== 'lost' && orderFor !== i.id && <Act onClick={() => openOrder(i.id)} disabled={busy === i.id}>Заказ</Act>}
                    {i.status === 'won' && !i.b2b_order_id && orderFor !== i.id && <Act onClick={() => openOrder(i.id)} disabled={busy === i.id}>Привязать заказ</Act>}
                    {i.status !== 'won' && i.status !== 'lost' && lostFor !== i.id && <Act onClick={() => { setLostFor(i.id); setLostReason('') }} disabled={busy === i.id}>Отказ</Act>}
                    {(i.status === 'won' || i.status === 'lost') && <Act onClick={() => setStatus(i, 'answered')} disabled={busy === i.id}>Вернуть в работу</Act>}
                    <span className="flex-1" />
                    {i.b2b_order_id && (
                      <Link href={`/b2b-orders/${i.b2b_order_id}`} className="text-[11px] font-semibold text-emerald-700 hover:underline">Заказ №{i.b2b_order_id} →</Link>
                    )}
                    {i.b2b_client_id ? (
                      <>
                        <Link href={`/calculator/b2b?clientId=${i.b2b_client_id}`} className="text-[11px] font-semibold text-blue-600 hover:underline">Расчёт →</Link>
                        <Link href={`/b2b-crm/${i.b2b_client_id}`} className="text-[11px] font-semibold text-blue-600 hover:underline">Карточка клиента →</Link>
                      </>
                    ) : (
                      <Act onClick={() => convert(i)} disabled={busy === i.id}>Создать клиента</Act>
                    )}
                  </div>

                  {quotes[i.id] && <QuotePanel v={quotes[i.id]} busy={quoting === i.id} onSelect={choices => runQuote(i.id, choices)} onClose={() => setQuotes(prev => {
                    const next = { ...prev }; delete next[i.id]; return next
                  })} />}

                  {orderFor === i.id && (
                    <div className="mt-2 rounded-lg border border-[#e4e4e0] p-2">
                      <div className="flex gap-1.5">
                        <input autoFocus className={input} placeholder="Номер заказа или клиент" value={orderQ}
                          onChange={e => setOrderQ(e.target.value)}
                          onKeyDown={e => { if (e.key === 'Enter' && orderQ.trim()) findOrder() }} />
                        <Act onClick={findOrder} disabled={finding || !orderQ.trim()} dark>{finding ? 'Ищу…' : 'Найти'}</Act>
                        <Act onClick={() => { setOrderFor(null); setFound(null) }}>Отмена</Act>
                      </div>
                      {found && found.length === 0 && (
                        <p className="text-[12px] text-[#6b6b66] mt-2">Не нашёл. Заказ ещё не заведён — заведите его в B2B и привяжите здесь.</p>
                      )}
                      {found && found.length > 0 && (
                        <div className="grid gap-1 mt-2">
                          {found.map(o => (
                            <button key={o.id} type="button" disabled={busy === i.id} onClick={() => linkOrder(i, o)}
                              className="text-left text-[12px] px-2 py-1.5 rounded-md hover:bg-[#f8f8f7] disabled:opacity-50">
                              <span className="font-semibold text-[#111110]">№{o.no}</span>
                              <span className="text-[#6b6b66]"> · {o.client ?? 'без клиента'} · {o.created_day} · {o.status}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      {i.status !== 'won' && (
                        <button type="button" onClick={async () => { await setStatus(i, 'won'); setOrderFor(null) }} disabled={busy === i.id}
                          className="text-[11px] text-[#9a9a95] hover:text-[#111110] mt-2">Заказ есть, но номера пока нет — отметить без него</button>
                      )}
                    </div>
                  )}

                  {lostFor === i.id && (
                    <div className="flex gap-1.5 mt-2">
                      <input autoFocus className={input} placeholder="Почему отказ: дорого, срок, не наш профиль…" value={lostReason}
                        onChange={e => setLostReason(e.target.value)} />
                      <Act onClick={async () => { await setStatus(i, 'lost', lostReason); setLostFor(null) }} disabled={busy === i.id} dark>Отказ</Act>
                      <Act onClick={() => setLostFor(null)}>Отмена</Act>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

type QuoteView = {
  spec: QuoteSpec
  clientId: number | null
  discountPercent: number
  doubts: string[]
  nothingToParse: boolean
  result: QuoteResult
}

const money = (n: number) => n.toLocaleString('ru-RU') + ' \u20bd'

// Панель просчёта. Показывает РАЗБОР рядом со сметой: менеджер должен видеть, что
// агент понял из переписки, иначе проверить сумму нечем. Подставленное агентом
// помечено звёздочкой — сказанное клиентом и додуманное обязаны различаться.
function QuotePanel({ v, onClose, busy, onSelect }: { v: QuoteView; onClose: () => void; busy: boolean; onSelect: (choices: Record<number, number>) => void }) {
  const r = v.result
  return (
    <div className="mt-3 rounded-xl border border-[#e4e4e0] bg-[#f8f8f7] p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest">Просчёт · черновик</p>
        <button onClick={onClose} className="text-[11px] text-[#9a9a95] hover:text-[#111110]">Скрыть</button>
      </div>

      {v.spec.lines.length > 0 && (
        <div className="mt-2 space-y-0.5">
          {v.spec.lines.map(raw => {
            const l = withDefaults(raw)
            return (
              <p key={l.n} className="text-[12px] text-[#6b6b66] font-mono">
                {l.material?.value ?? '—'} · {l.thicknessMm ? `${l.thicknessMm.value} мм` : '—'} ·{' '}
                {l.widthMm && l.heightMm ? `${l.widthMm.value}\u00d7${l.heightMm.value}` : '—'} ·{' '}
                {l.quantity ? `${l.quantity.value} шт${l.quantity.origin === 'default' ? '*' : ''}` : '—'}
                {l.edge && ` · ${EDGE_LABEL[l.edge.value]}`}
                {l.tempered?.value && ' · закалка'}
              </p>
            )
          })}
        </div>
      )}

      {v.doubts.length > 0 && (
        <p className="mt-2 text-[12px] text-amber-700">
          Разбору верить нельзя: {v.doubts.join('; ')}. Посчитайте руками.
        </p>
      )}

      {!v.doubts.length && r.kind === 'quote' && (
        <>
          <div className="mt-2 space-y-1">
            {r.lines.map(l => (
              <div key={l.n} className="flex items-baseline justify-between gap-2 text-[12px]">
                <span className="text-[#111110]">№{l.materialId} · {l.title} \u00d7 {l.quantity}</span>
                <span className="font-mono font-semibold text-[#111110] shrink-0">{money(l.total)}</span>
              </div>
            ))}
          </div>
          <div className="flex items-baseline justify-between gap-2 mt-2 pt-2 border-t border-[#e4e4e0]">
            <span className="text-[12px] font-semibold text-[#111110]">Итого</span>
            <span className="text-[14px] font-mono font-semibold text-[#111110]">{money(r.total)}</span>
          </div>
          <p className="text-[11px] text-[#9a9a95] mt-1">Кромка в цене. Доставка и монтаж считаются отдельно.</p>
          <p className="text-[11px] text-[#6b6b66]">{v.clientId ? `Скидка покупателя ${v.discountPercent}%. Для индивидуального прайса действует договорная цена.` : 'Покупатель не привязан. Расчёт по общему прайсу.'}</p>
          {r.assumptions.map((a, k) => <p key={k} className="text-[11px] text-amber-700 mt-1">* {a}</p>)}
          {r.questions.map((q, k) => <p key={k} className="text-[12px] text-[#111110] mt-1.5">Спросить: {q}</p>)}
        </>
      )}

      {!v.doubts.length && r.kind === 'incomplete' && (
        <div className="mt-2">
          <p className="text-[12px] text-[#111110]">Цены пока нет — не хватает данных. Спросить:</p>
          {r.materialChoices && <form onSubmit={event => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            onSelect(Object.fromEntries(Array.from(data, ([line, id]) => [line, Number(id)])))
          }}>
            {r.materialChoices.map(c => <label key={c.line} className="block my-2">Стекло для позиции {c.line}
              <select name={String(c.line)} required defaultValue="" className={input}>
                <option value="" disabled>Выберите артикул</option>
                {c.options.map(m => <option key={m.id} value={m.id}>№{m.id} · {m.name}</option>)}
              </select>
            </label>)}
            <button disabled={busy} className="underline">Рассчитать с выбранным стеклом</button>
          </form>}
          {!r.materialChoices && r.questions.map((q, k) => <p key={k} className="text-[12px] text-[#6b6b66] mt-0.5">\u2014 {q}</p>)}
        </div>
      )}

      {!v.doubts.length && r.kind === 'refused' && (
        <div className="mt-2">
          {r.reasons.map((x, k) => (
            <p key={k} className="text-[12px] text-red-700 mt-0.5">
              {x.why}{x.instead ? ` \u2014 ${x.instead}` : ''}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}

function Act({ children, onClick, disabled, dark }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; dark?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg whitespace-nowrap disabled:opacity-40 ${dark ? 'bg-[#111110] text-white hover:bg-[#2a2a28]' : 'border border-[#e4e4e0] text-[#111110] hover:bg-[#f8f8f7]'}`}>
      {children}
    </button>
  )
}

type Person = { id: string; name: string; role: string; telegram: boolean; on: boolean }

// Кому уходят уведомления о новых заявках. Видит только владелец: у остальных API отвечает 403,
// и блок не рисуется.
function NotifyPanel() {
  const [people, setPeople] = useState<Person[] | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    fetch('/api/b2b/inquiries/notify').then(r => r.ok ? r.json() : null).then(j => {
      if (alive && j?.people) setPeople(j.people as Person[])
    }).catch(() => {})
    return () => { alive = false }
  }, [])

  if (!people) return null
  const on = people.filter(p => p.on)

  async function toggle(p: Person) {
    setBusy(p.id)
    const r = await sendOrToast('Не сохранено', '/api/b2b/inquiries/notify', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: p.id, on: !p.on }),
    })
    if (r) setPeople(ps => ps?.map(x => x.id === p.id ? { ...x, on: !p.on } : x) ?? null)
    setBusy(null)
  }

  return (
    <div className="bg-white border border-[#e4e4e0] rounded-xl px-4 py-3 mb-4">
      <button onClick={() => setOpen(o => !o)} className="w-full flex items-center justify-between gap-3 text-left">
        <span className="text-[12px] text-[#111110]">
          <span className="font-semibold">Уведомления в Telegram:</span>{' '}
          {on.length ? on.map(p => p.name).join(', ') : <span className="text-red-600">никому</span>}
        </span>
        <span className="text-[11px] font-semibold text-blue-600 shrink-0">{open ? 'Свернуть' : 'Изменить'}</span>
      </button>
      {open && (
        <div className="mt-3 grid gap-1.5">
          {people.map(p => (
            <label key={p.id} className="flex items-center gap-2 text-[13px] text-[#111110]">
              <input type="checkbox" checked={p.on} disabled={busy === p.id} onChange={() => toggle(p)} />
              <span>{p.name}</span>
              <span className="text-[11px] text-[#9a9a95]">{p.role}</span>
              {!p.telegram && <span className="text-[11px] text-amber-600">бот не привязан — не получит</span>}
            </label>
          ))}
          <p className="text-[11px] text-[#9a9a95] mt-1">
            Получатель видит телефон и запрос клиента. Если отмечен ровно один сотрудник (не владелец), заявки из чатов Авито назначаются ему.
          </p>
        </div>
      )}
    </div>
  )
}

// Пороги уровня заявки (этап В5). Видят все, кто видит заявки, — иначе на экране не
// объяснить, почему «партия»; меняет только владелец: это решение о том, что считать
// промышленным заказом, а не настройка интерфейса. Пока значения поставил не владелец,
// рядом стоит «стартовое» — чтобы цифра не выглядела согласованной.
function ThresholdsPanel({ t, canEdit, onSaved }: {
  t: Thresholds; canEdit: boolean; onSaved: (v: Thresholds) => void
}) {
  const [open, setOpen] = useState(false)
  const [batch, setBatch] = useState(String(t.batchFrom))
  const [large, setLarge] = useState(String(t.largeFrom))
  const [saving, setSaving] = useState(false)

  async function save() {
    setSaving(true)
    const r = await sendOrToast('Пороги не сохранены', '/api/b2b/inquiries/thresholds', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ batchFrom: Number(batch), largeFrom: Number(large) }),
    })
    setSaving(false)
    if (!r) return
    const j = await r.json().catch(() => null) as { thresholds?: Thresholds } | null
    if (j?.thresholds) onSaved(j.thresholds)
    toast.success('Пороги сохранены')
    setOpen(false)
  }

  return (
    <div className="bg-white border border-[#e4e4e0] rounded-xl px-4 py-3 mb-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[12px] text-[#111110]">
          <span className="font-semibold">Уровень заявки:</span>{' '}
          {TIER_LABEL.batch} от {t.batchFrom} шт, {TIER_LABEL.large} от {t.largeFrom} шт
          {t.isStarter && <span className="ml-1.5 text-[11px] text-amber-600">стартовое — не ваше значение</span>}
        </span>
        {canEdit && (
          <button onClick={() => setOpen(o => !o)} className="text-[11px] font-semibold text-blue-600 shrink-0">
            {open ? 'Свернуть' : 'Изменить'}
          </button>
        )}
      </div>
      {open && canEdit && (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div>
            <label className={label}>Партия от, шт</label>
            <input className={`${input} w-28`} inputMode="numeric" value={batch} onChange={e => setBatch(e.target.value)} />
          </div>
          <div>
            <label className={label}>Крупное от, шт</label>
            <input className={`${input} w-28`} inputMode="numeric" value={large} onChange={e => setLarge(e.target.value)} />
          </div>
          <button onClick={save} disabled={saving}
            className="text-[12px] font-semibold text-white bg-[#111110] px-3 py-2 rounded-lg hover:bg-[#2a2a28] disabled:opacity-40">
            {saving ? 'Сохраняю…' : 'Сохранить'}
          </button>
          <p className="text-[11px] text-[#9a9a95] basis-full">
            Порог меняет сортировку и подпись у новых заявок. Уже разобранные заявки остаются с прежней отметкой:
            их уровень считался по порогу, который стоял в момент разбора.
          </p>
        </div>
      )}
    </div>
  )
}
