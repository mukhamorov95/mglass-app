'use client'

import DealTasks from './DealTasks'
import DealQuoteVersions from './DealQuoteVersions'
import DealFeed from './DealFeed'
import DealAiPanel from './DealAiPanel'
import Composer, { type ComposeChannel } from './Composer'
import DealDocuments, { newContractHref } from './DealDocuments'
import DealSmeta from './DealSmeta'
import CallButton from '@/app/crm/CallButton'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, usePathname } from 'next/navigation'
import { formatPhone, telHref, waHref } from '@/lib/b2c/phoneKey'
import type { DealStage } from '@/lib/b2c/dealProgress'
import { kpItemsFromCalcs } from '@/lib/kp/fromQuick'
import { calculationFamilies, type CalculationFamily } from '@/lib/kp/calculationRevisions'
import { toast, sendOrToast, responseError, NETWORK_ERROR } from '@/lib/toast'
import { confirmDialog } from '@/lib/dialog'
import { PAYMENT_LABEL } from '@/lib/measure/money'
import { LOSS_REASONS } from '@/lib/crm/lossReasons'
import { PRODUCTS } from '@/lib/crm/appDeals'
import { BTN, BTN_GHOST, BTN_PRI } from '@/lib/crm/ui'
import { Bar } from '@/app/crm/CrmUi'

// Карточка Сделки (B2C). Паттерн — как /b2b-deal, но модель своя (deals — тонкая
// группировка по объекту). Этаж и деньги приходят с сервера тем же кодом, что
// считает доску (lib/b2c/dealProgress) — иначе два экрана расходятся об одной сделке.

type Deal = {
  id: number; client_name: string; phone: string; address: string
  manager_id: string | null; manager: { name: string | null } | null; amo_lead_id: string | null; created_by_name: string | null
  source: string | null; archived_at: string | null
  lost_at: string | null; lost_reason: string | null; next_contact_at: string | null
  created_at: string; updated_at: string
  system_of_record?: string | null; title?: string | null; stage?: string | null; stage_changed_at?: string | null
  price?: number | string | null; product?: string | null; tags?: string[] | null; won_at?: string | null
  order_no?: string | null
}
type Note = { id: number; text: string; author_name: string | null; created_at: string }
type SiteLead = { id: number; created_at: string; line: string | null; note?: string | null; source?: string | null }
type Sibling = { id: number; client_name: string | null; address: string | null; created_at: string; archived_at: string | null }
type KpCandidate = {
  id: number; number: string; client_name: string | null; client_phone: string | null
  client_address: string | null; total: number; status: string; created_at: string; manager_name: string | null
}
// Каналы как в АМО. Список в коде: меняется чаще схемы, в базе — просто текст.
const SOURCES: { id: string; label: string }[] = [
  { id: 'avito',     label: 'Авито' },
  { id: 'site',      label: 'Заявка с сайта' },
  { id: 'call',      label: 'Звонок' },
  { id: 'recommend', label: 'Рекомендация' },
  { id: 'partner',   label: 'Партнёр / дизайнер' },
  { id: 'repeat',    label: 'Повторный клиент' },
  { id: 'other',     label: 'Другое' },
]
const sourceLabel = (id?: string | null) => SOURCES.find(s => s.id === id)?.label ?? (id || '')
type Calc = {
  id: number; product_type: string; final_price: number; margin: number
  status: string; created_at: string; client_name: string | null; client_phone: string | null; parent_calc_id: number | null
  input_data?: Record<string, unknown>
}
type Doc = { id: number; number: string; total: number; status: string; manager_name: string | null; created_at: string }
type Contract = Doc & { kp_id: number | null; make_sum: number | null; install_sum: number | null }
// Счета B2B-контура (приходят из /documents) — к рознице отношения не имеют,
// розничный счёт ниже: type Invoice.
type B2BInvoice = { id: number; invoice_no: string; amount: number; status: string; issued_at: string | null; paid_at: string | null }
type Measure = {
  id: number; status: string; is_repeat: boolean | null; scope: string | null; measurer_name: string | null; scheduled_at: string | null; photos: string[] | null; created_at: string
  visit_price: number | null; actual_price: number | null; price_note: string | null; visit_payment: 'onsite' | 'company' | 'unpaid' | null; measurer_fee: number | null; result_note: string | null
  cancel_reason?: string | null; cancelled_by_name?: string | null
}
type Payment = { id: number; kind: string; amount: number; paid_at: string; entered_by_name: string | null; note: string | null; invoice_id: number | null; method?: string | null; contract_id?: number | null }
type ClientContract = { id: number; number: string; total: number; deal_id: number; date: string | null }
// Как пришли деньги — словами бухгалтерии.
const PAY_METHOD: { key: string; label: string }[] = [
  { key: 'account', label: 'На расчётный счёт' },
  { key: 'cash', label: 'Наличные' },
  { key: 'link', label: 'По ссылке (эквайринг)' },
  { key: 'card', label: 'На карту' },
]
const methodLabel = (k?: string | null) => PAY_METHOD.find(m => m.key === k)?.label ?? null
type Invoice = {
  id: number; number: string; amount: number; purpose: string; issued_at: string; due_at: string | null
  status: string; state: 'issued' | 'paid' | 'cancelled'; paid: number; remaining: number
  contract_id: number | null; created_by_name: string | null; created_at: string
}
// Назначение счёта — словами владельца, как у оплат.
const INVOICE_PURPOSE: Record<string, string> = {
  prepay: 'Предоплата', balance: 'Остаток', install: 'Остаток за монтаж', full: 'Полная сумма',
}
type DealFile = { id: number; kind: string; url: string; name: string | null; uploaded_by_name: string | null; created_at: string }

// Слова владельца дословно — не «частичная оплата 1/2/3».
const PAY_KIND: { key: string; label: string }[] = [
  { key: 'prepay', label: 'Предоплата' },
  { key: 'balance', label: 'Остаток' },
  { key: 'install', label: 'Остаток за монтаж' },
]
const payLabel = (k: string) => PAY_KIND.find(x => x.key === k)?.label ?? k

const DOC_STATUS: Record<string, string> = { draft: 'Черновик', final: 'Готово', sent: 'Отправлен', signed: 'Подписан', issued: 'Выставлен', paid: 'Оплачен', cancelled: 'Отменён' }
const MEASURE_STATUS: Record<string, { label: string; tone: string }> = {
  new:       { label: 'Заявка отправлена', tone: 'bg-[var(--mg-orangeBg)] text-[var(--mg-orange)]' },
  scheduled: { label: 'Замер назначен',    tone: 'bg-[var(--mg-blueBg)] text-[var(--mg-blue)]' },
  done:      { label: 'Замер выполнен',    tone: 'bg-[var(--mg-greenBg)] text-[var(--mg-green)]' },
  issue:     { label: 'Проблема на замере', tone: 'bg-[var(--mg-redBg)] text-[var(--mg-red)]' },
  cancelled: { label: 'Замер отменён',     tone: 'bg-[var(--mg-fill2)] text-[var(--mg-label2)]' },
}

const fmt = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`
const date = (s: string) => new Date(s).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' })
const PRODUCT: Record<string, string> = { mirror: '🪞 Зеркало', shower: '🚿 Душевая', shower_standard: '🚿 Душевая', shower_budget: '🚿 Душевая', loft: '🏗️ Лофт', railing: '🪜 Ограждение', quick: '⚡ Быстрый' }
const CALC_STATUS: Record<string, string> = { draft: 'Черновик', sent: 'Отправлено', approved: 'Согласовано', rejected: 'Отказ' }

// Блоки, которые грузятся отдельно: сбой одного не должен выглядеть как «пусто».
type LoadKey = 'docs' | 'notes' | 'payments' | 'files' | 'invoices'

async function loadFailure(r: Response | null): Promise<string> {
  return r ? responseError(r) : NETWORK_ERROR
}

function LoadError({ what, reason, className = 'px-5 py-4' }: { what: string; reason: string; className?: string }) {
  return (
    <p role="alert" className={`${className} text-[13px] text-[var(--mg-red)]`}>
      Не удалось загрузить {what}: {reason}. Обновите страницу.
    </p>
  )
}

const TONE: Record<string, string> = {
  plain: 'bg-[var(--mg-fill2)] text-[var(--mg-label2)]', sent: 'bg-[var(--mg-blueBg)] text-[var(--mg-blue)]',
  warn: 'bg-[var(--mg-orangeBg)] text-[var(--mg-orange)]', good: 'bg-[var(--mg-greenBg)] text-[var(--mg-green)]',
}

export default function DealPage() {
  const params = useParams()
  // Внутри CRM (/crm/deal/…) карточка открывается в оболочке CRM — и ссылки назад ведут туда же.
  const inCrm = usePathname()?.startsWith('/crm/') ?? false
  const dealBase = inCrm ? '/crm/deal' : '/deal'
  const backHref = inCrm ? '/crm/pipeline' : '/deals'
  const id = Number(params.id)
  const [feedVersion, setFeedVersion] = useState(0)
  const [deal, setDeal] = useState<Deal | null>(null)
  const [calcs, setCalcs] = useState<Calc[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [edit, setEdit] = useState(false)
  const [assignees, setAssignees] = useState<{ id: string; name: string | null }[]>([])
  const [pickedManager, setPickedManager] = useState('')
  const [form, setForm] = useState({ client_name: '', phone: '', address: '', amo_lead_id: '', source: '', product: '', price: '', order_no: '' })
  const [siblings, setSiblings] = useState<Sibling[]>([])
  const [siteLeads, setSiteLeads] = useState<SiteLead[]>([])
  const [stage, setStage] = useState<DealStage | null>(null)
  const [funnelStages, setFunnelStages] = useState<string[] | null>(null)
  const [money, setMoney] = useState<{ value: number; paid: number; remaining: number } | null>(null)
  const [kpPick, setKpPick] = useState<KpCandidate[] | null>(null)
  const [kpBusy, setKpBusy] = useState(false)
  const [kpVersions, setKpVersions] = useState<CalculationFamily<Calc>[] | null>(null)
  const [archiving, setArchiving] = useState(false)
  const [notes, setNotes] = useState<Note[]>([])
  const [noteText, setNoteText] = useState('')
  const [contactId, setContactId] = useState<number | null | undefined>(undefined)
  const [preferred, setPreferred] = useState<string | null>(null)
  const [channel, setChannel] = useState<ComposeChannel>('note')
  const [reply, setReply] = useState({ viewerId: '', enabled: false, channels: [] as string[], sender: null as string | null })
  const onContact = useCallback((cid: number | null, ch: string | null, enabled: boolean, channels: string[], sender: string | null, viewerId: string) => {
    setContactId(cid); setPreferred(ch); setReply({ viewerId, enabled, channels, sender })
  }, [])
  const [noteBusy, setNoteBusy] = useState(false)
  const [lostOpen, setLostOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [tab, setTab] = useState<'calcs' | 'docs' | 'money' | 'orders'>('calcs')
  // Телефон: шапка и следующий шаг всегда сверху, остальное — тремя вкладками, а не одной лентой.
  const [mTab, setMTab] = useState<'chat' | 'deal' | 'work' | 'ai'>('chat')
  const hid = (t: 'chat' | 'deal' | 'work' | 'ai') => (mTab === t ? '' : 'max-xl:hidden')
  const [docs, setDocs] = useState<{ kps: Doc[]; contracts: Contract[]; invoices: B2BInvoice[]; measures: Measure[] } | null>(null)
  const [measuring, setMeasuring] = useState(false)
  const [measureForm, setMeasureForm] = useState<{ kind: 'new' | 'repeat'; address: string; scope: string; visit_price: string; payer: string; measurer_fee: string; notes: string } | null>(null)
  const [payments, setPayments] = useState<Payment[] | null>(null)
  const [clientContracts, setClientContracts] = useState<ClientContract[]>([])
  const [files, setFiles] = useState<DealFile[] | null>(null)
  const [payForm, setPayForm] = useState({ kind: 'prepay', amount: '', paid_at: new Date().toISOString().slice(0, 10), invoice_id: '', method: 'account', contract_id: '' })
  const [payingSave, setPayingSave] = useState(false)
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [invForm, setInvForm] = useState({ amount: '', purpose: 'prepay', due_at: '' })
  const [invBusy, setInvBusy] = useState(false)
  const [invOpen, setInvOpen] = useState(false)
  const [loadErr, setLoadErr] = useState<Partial<Record<LoadKey, string>>>({})
  const markLoad = (key: LoadKey, reason: string | null) =>
    setLoadErr(e => ({ ...e, [key]: reason ?? undefined }))

  async function load() {
    setLoading(true)
    try {
      const r = await fetch(`/api/deals/${id}`)
      if (!r.ok) {
        setError(r.status === 403 ? 'Нет доступа к этой сделке'
          : r.status === 404 ? 'Сделка не найдена'
          : `Не удалось загрузить сделку: ${await responseError(r)}`)
        return
      }
      const j = await r.json()
      setAssignees(j.assignees ?? [])
      setPickedManager(j.deal.manager_id ?? '')
      setDeal(j.deal); setCalcs(j.calculations ?? []); setSiblings(j.siblings ?? []); setSiteLeads(j.siteLeads ?? [])
      setStage(j.stage ?? null); setMoney(j.money ?? null); setFunnelStages(j.funnelStages ?? null)
      setForm({ client_name: j.deal.client_name ?? '', phone: j.deal.phone ?? '', address: j.deal.address ?? '', amo_lead_id: j.deal.amo_lead_id ?? '', source: j.deal.source ?? '', product: j.deal.product ?? '', price: j.deal.price != null ? String(j.deal.price) : '', order_no: j.deal.order_no ?? '' })
      setError(null)
      loadDocs()      // документы и замер грузим сразу — блок замера виден без открытия вкладки
      loadPayments()  // оплаты — для вкладки «Деньги»
      loadFiles()     // чертёж и файлы сделки
      loadNotes()     // о чём договорились
      loadInvoices()  // счета сделки
    } catch { setError('Сеть недоступна') } finally { setLoading(false) }
  }
  // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps
  useEffect(() => { if (id) load() }, [id])

  // С доски приходят на конкретный шаг: #docs — документы, #money — деньги.
  // Иначе «Отметить оплату» открывало карточку на расчётах и деньги надо было искать.
  useEffect(() => {
    const h = window.location.hash.replace('#', '')
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (h === 'docs' || h === 'money') setTab(h)
  }, [])

  async function save() {
    setSaving(true)
    try {
      const r = await sendOrToast('Изменения сделки не сохранены', `/api/deals/${id}`,
        { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          ...form,
          product: deal?.system_of_record === 'app' && form.product !== (deal.product ?? '') ? form.product : undefined,
          price: deal?.system_of_record === 'app' ? form.price : undefined,
          manager_id: inCrm && pickedManager && pickedManager !== deal?.manager_id ? pickedManager : undefined,
        }) },
        'Данные остались в форме — нажмите «Сохранить» ещё раз')
      if (r) { setEdit(false); await load() }
    } finally { setSaving(false) }
  }

  // Открыть расчёт для пересчёта: снимок quick → sessionStorage, дальше калькулятор
  // восстановит поля. Открытие даёт НОВЫЙ расчёт (первичный остаётся в сделке).
  function reopenQuick(c: Calc) {
    if (!c.input_data) return
    // Несём контекст: __parentCalcId связывает вторичный расчёт с первичным,
    // __dealId кладёт пересчёт в ТУ ЖЕ сделку (тот же объект, не спрашиваем заново).
    const payload = { ...c.input_data, __parentCalcId: c.id, __dealId: deal!.id }
    try { sessionStorage.setItem('mglass_quick_reopen', JSON.stringify(payload)) } catch { /* ignore */ }
    window.location.assign('/calculator/quick')
  }

  async function detach(calcId: number) {
    const r = await sendOrToast('Расчёт не убран из сделки', `/api/deals/${id}/attach`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ calc_id: calcId, detach: true }) })
    if (r) toast.success('Расчёт убран из сделки', { detail: 'Сам расчёт не удалён — он остался в истории расчётов.' })
    await load()
  }

  // Архив вместо удаления: к сделке привязаны расчёты, КП, договоры, замеры и
  // деньги — стереть их необратимо, поэтому карточка только прячется.
  async function toggleArchive() {
    if (!deal) return
    const toArchive = !deal.archived_at
    if (toArchive && !(await confirmDialog({
      title: 'Убрать сделку в архив?',
      text: 'Она пропадёт с доски, но останется вместе с расчётами и документами — вернуть можно в любой момент.',
      confirmLabel: 'В архив',
    }))) return
    setArchiving(true)
    try {
      const r = await sendOrToast(toArchive ? 'Сделка не убрана в архив' : 'Сделка не возвращена из архива', `/api/deals/${id}`,
        { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archived: toArchive }) })
      if (r) {
        if (toArchive) window.location.assign(inCrm ? '/crm/pipeline' : '/deals/board')
        else { toast.success('Сделка возвращена из архива', { detail: 'Она снова на доске сделок.' }); await load() }
      }
    } finally { setArchiving(false) }
  }

  // Подтянуть КП, сделанное до появления сделки. Список кандидатов — по телефону
  // и имени; выбирает человек, молча ничего не приклеиваем.
  async function loadKpCandidates() {
    setKpBusy(true)
    try {
      const r = await sendOrToast('Не удалось загрузить список КП', `/api/deals/${id}/kp-candidates`)
      const j = r ? await r.json().catch(() => ({})) : {}
      if (r) setKpPick(j.candidates ?? [])
    } finally { setKpBusy(false) }
  }
  async function attachKp(kpId: number) {
    setKpBusy(true)
    try {
      const r = await sendOrToast('КП не привязано к сделке', `/api/deals/${id}/kp-candidates`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kp_id: kpId }) })
      if (r) {
        setKpPick(null)
        toast.success('КП привязано к сделке', { detail: 'Оно во вкладке «Документы».', action: { label: 'Открыть документы', onClick: () => setTab('docs') } })
        await loadDocs()
      }
    } finally { setKpBusy(false) }
  }

  async function loadInvoices() {
    try {
      const r = await fetch(`/api/deals/${id}/invoices`)
      const j = await r.json().catch(() => ({}))
      if (r.ok) { setInvoices(j.invoices ?? []); markLoad('invoices', null) }
      else markLoad('invoices', await loadFailure(r))
    } catch { markLoad('invoices', await loadFailure(null)) }
  }
  // Счёт выставляется на СВОЮ сумму: предоплата, остаток или монтаж отдельно.
  async function createInvoice() {
    const amount = Number(String(invForm.amount).replace(/[^\d.]/g, ''))
    if (!(amount > 0)) return
    setInvBusy(true)
    try {
      const contractId = docs?.contracts?.[0]?.id ?? null
      const r = await sendOrToast('Счёт не выставлен', `/api/deals/${id}/invoices`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount, purpose: invForm.purpose, due_at: invForm.due_at || null, contract_id: contractId }),
      }, 'Данные остались в форме — нажмите «Выставить» ещё раз')
      if (r) { setInvForm({ amount: '', purpose: 'prepay', due_at: '' }); setInvOpen(false); await loadInvoices() }
    } finally { setInvBusy(false) }
  }
  async function cancelInvoice(invoiceId: number) {
    if (!(await confirmDialog({
      title: 'Отменить счёт?',
      text: 'Запись останется, номер не переиспользуется.',
      confirmLabel: 'Отменить счёт', cancelLabel: 'Не отменять', danger: true,
    }))) return
    const r = await sendOrToast('Счёт не отменён', `/api/deals/${id}/invoices`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invoice_id: invoiceId, status: 'cancelled' }),
    })
    if (r) await loadInvoices()
  }

  async function loadNotes() {
    try {
      const r = await fetch(`/api/deals/${id}/notes`)
      const j = await r.json().catch(() => ({}))
      if (r.ok) { setNotes(j.notes ?? []); markLoad('notes', null) }
      else markLoad('notes', await loadFailure(r))
    } catch { markLoad('notes', await loadFailure(null)) }
  }
  async function addNote() {
    const text = noteText.trim()
    if (!text) return
    setNoteBusy(true)
    try {
      const r = await sendOrToast('Запись не сохранена', `/api/deals/${id}/notes`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }),
      }, 'Текст остался в поле — нажмите «Записать» ещё раз')
      if (r) { setNoteText(''); await loadNotes() }
    } finally { setNoteBusy(false) }
  }

  // Отказ — исход, а не удаление: причина остаётся в сделке.
  async function markLost(reason: string) {
    // Сделка приложения — через смену этапа: так отказ попадает в историю этапов.
    const app = deal?.system_of_record === 'app'
    const r = await sendOrToast('Отказ не записан', app ? `/api/crm/deals/${id}/stage` : `/api/deals/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(app ? { lost: true, reason } : { lost: true, lost_reason: reason }),
    }, 'Выберите причину ещё раз')
    if (r) { setLostOpen(false); await load() }
  }
  async function unLost() {
    const r = await sendOrToast('Сделка не возвращена в работу', `/api/deals/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lost: false }),
    })
    if (r) await load()
  }

  async function loadDocs() {
    try {
      const r = await fetch(`/api/deals/${id}/documents`)
      const j = await r.json().catch(() => ({}))
      if (r.ok) {
        setDocs({ kps: j.kps ?? [], contracts: j.contracts ?? [], invoices: j.invoices ?? [], measures: j.measures ?? [] })
        markLoad('docs', null)
      } else markLoad('docs', await loadFailure(r))
    } catch { markLoad('docs', await loadFailure(null)) }
  }
  function openTab(k: 'calcs' | 'docs' | 'money' | 'orders') { setTab(k) }

  // Последний не отменённый замер сделки: есть — новая заявка по умолчанию повторная.
  const priorMeasure = docs?.measures.find(m => m.status !== 'cancelled') ?? null

  // Отправить на замер: заявка с данными сделки. Замерщик увидит её в своём кабинете;
  // отметка и файлы вернутся сюда через deal_id. Цена выезда и гонорар — сразу здесь.
  async function sendMeasure() {
    if (!deal || !measureForm) return
    // Адрес обязателен — иначе замерщику некуда ехать. В сделке не было → записываем
    // и в саму сделку (по адресу ищут карточку — прямое требование владельца).
    const addr = measureForm.address.trim()
    if (!addr) { toast.error('Укажите адрес объекта', { detail: 'Замерщику нужно куда ехать.' }); return }
    if (!(deal.address || '').trim()) {
      await sendOrToast('Адрес не записан в сделку', `/api/deals/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_name: deal.client_name, phone: deal.phone, address: addr, amo_lead_id: deal.amo_lead_id ?? '' }) },
        'Заявка на замер всё равно уйдёт с этим адресом; в сделку его можно внести через «Изменить»')
    }
    setMeasuring(true)
    try {
      const r = await sendOrToast('Заявка на замер не отправлена', `/api/deals/${id}/measure`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...measureForm, is_repeat: measureForm.kind === 'repeat', address: addr, measurer_fee: measureForm.measurer_fee.trim() || undefined }) },
        'Нажмите «Отправить на замер» ещё раз')
      if (r) {
        setMeasureForm(null)
        toast.success('Заявка на замер отправлена', { detail: 'Замерщик увидит её в своём кабинете, статус — здесь, в карточке сделки.' })
        await load()
      }
    } finally { setMeasuring(false) }
  }
  async function attachMeasure(reqId: number, file: File) {
    const fd = new FormData(); fd.append('file', file)
    const r = await sendOrToast(`Файл «${file.name}» не приложен к замеру`, `/api/measure-requests/${reqId}/photo`, { method: 'POST', body: fd },
      'Выберите файл ещё раз')
    if (r) { toast.success('Файл замера приложен'); await loadDocs() }
  }

  async function loadPayments() {
    try {
      const r = await fetch(`/api/deals/${id}/payments`)
      const j = await r.json().catch(() => ({}))
      if (r.ok) { setPayments(j.payments ?? []); setClientContracts(j.contracts ?? []); markLoad('payments', null) }
      else markLoad('payments', await loadFailure(r))
    } catch { markLoad('payments', await loadFailure(null)) }
  }
  async function addPayment() {
    const amount = Number(String(payForm.amount).replace(/[^\d.]/g, ''))
    if (!(amount > 0)) return
    setPayingSave(true)
    try {
      const r = await sendOrToast('Оплата не записана', `/api/deals/${id}/payments`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: payForm.kind, amount, paid_at: payForm.paid_at, invoice_id: payForm.invoice_id || null, method: payForm.method || null, contract_id: payForm.contract_id || null }),
      }, 'Данные остались в форме — нажмите «Отметить» ещё раз')
      if (r) {
        const j = await r.json().catch(() => ({})) as { ledgerWarning?: string | null }
        if (j.ledgerWarning) toast.error(j.ledgerWarning)
        setPayForm(f => ({ ...f, amount: '', invoice_id: '' })); await Promise.all([loadPayments(), loadInvoices(), reloadMoney()])
      }
    } finally { setPayingSave(false) }
  }
  async function deletePayment(pid: number) {
    const p = payments?.find(x => x.id === pid)
    if (!(await confirmDialog({
      title: 'Удалить оплату?',
      text: p ? `${Math.round(p.amount).toLocaleString('ru-RU')} ₽ от ${new Date(p.paid_at).toLocaleDateString('ru-RU')}. Остаток по сделке пересчитается.` : 'Остаток по сделке пересчитается.',
      confirmLabel: 'Удалить', danger: true,
    }))) return
    const r = await sendOrToast('Оплата не удалена', `/api/deals/${id}/payments`,
      { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ payment_id: pid }) })
    if (r) await Promise.all([loadPayments(), loadInvoices(), reloadMoney()])
  }
  // Итог «оплачено · остаток» считает сервер тем же кодом, что доска, — после оплаты перечитываем.
  async function reloadMoney() {
    const r = await fetch(`/api/deals/${id}`, { cache: 'no-store' }).catch(() => null)
    if (!r?.ok) return
    const j = await r.json().catch(() => null)
    if (j) { setMoney(j.money ?? null); setStage(j.stage ?? null) }
  }

  async function loadFiles() {
    try {
      const r = await fetch(`/api/deals/${id}/files`)
      const j = await r.json().catch(() => ({}))
      if (r.ok) { setFiles(j.files ?? []); markLoad('files', null) }
      else markLoad('files', await loadFailure(r))
    } catch { markLoad('files', await loadFailure(null)) }
  }
  async function uploadFile(file: File) {
    const fd = new FormData(); fd.append('file', file); fd.append('kind', 'drawing')
    const r = await sendOrToast(`Файл «${file.name}» не загружен`, `/api/deals/${id}/files`, { method: 'POST', body: fd },
      'Выберите файл ещё раз')
    if (r) { toast.success('Файл приложен к сделке', { detail: 'Он в блоке «Чертёж и файлы» на вкладке «Документы».' }); await loadFiles() }
  }
  async function deleteFile(fid: number) {
    const f = files?.find(x => x.id === fid)
    if (!(await confirmDialog({
      title: 'Удалить файл?',
      text: f?.name ? `«${f.name}» пропадёт из сделки.` : 'Файл пропадёт из сделки.',
      confirmLabel: 'Удалить', danger: true,
    }))) return
    const r = await sendOrToast('Файл не удалён', `/api/deals/${id}/files`,
      { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file_id: fid }) })
    if (r) await loadFiles()
  }

  // «Сделать КП» из карточки: клиент, адрес и позиции из расчётов сделки уже подставлены —
  // менеджер их вводил при просчёте, повторно не заставляем. deal_id несёт связь в КП.
  function makeKp() {
    if (!deal || !calcs.length) return
    const families = calculationFamilies(calcs)
    if (families.some(f => f.versions.length > 1)) setKpVersions(families)
    else openKpDraft(families.map(f => f.latest))
  }

  function openKpDraft(selected: Calc[]) {
    if (!deal || !selected.length) return
    const { items, total } = kpItemsFromCalcs(selected.map(c => ({
      product_type: c.product_type,
      final_price: c.final_price,
      label: PRODUCT[c.product_type] ?? c.product_type,
      input_data: c.input_data,
    })))
    const prefill = {
      title: (deal.client_name || 'Коммерческое предложение').toUpperCase(),
      items, subtotal: total, total,
      deal_id: deal.id, client_name: deal.client_name, client_phone: deal.phone, client_address: deal.address,
    }
    try { sessionStorage.setItem('mglass_kp_prefill', JSON.stringify(prefill)) } catch {
      toast.error('Черновик КП не открыт', { detail: 'Браузер не смог передать расчёты и связь со сделкой. Попробуйте ещё раз.' })
      return
    }
    setKpVersions(null)
    window.location.assign('/kp')
  }

  if (loading) return (
    <div role="status" aria-label="Загружаю сделку" className="p-3 sm:p-6 max-w-3xl mx-auto space-y-4">
      <Bar w={70} h={10} />
      <div className="rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] px-5 py-4 flex justify-between gap-4">
        <div className="space-y-2.5 flex-1"><Bar w="40%" h={18} /><Bar w="60%" h={11} /><Bar w="30%" h={9} /></div>
        <div className="space-y-2 flex flex-col items-end"><Bar w={110} h={18} /><Bar w={140} h={9} /></div>
      </div>
      <div className="flex flex-wrap gap-1.5">{[104, 96, 76, 140, 110, 70].map((w, i) => <Bar key={i} w={w} h={28} className="rounded-md" />)}</div>
      {[3, 2].map((n, i) => (
        <div key={i} className="rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] px-5 py-4 space-y-2.5">
          <Bar w={120} h={9} />{Array.from({ length: n }, (_, j) => <Bar key={j} w={`${60 + j * 12}%`} h={11} />)}
        </div>
      ))}
    </div>
  )
  if (error || !deal) return (
    <div className="p-6">
      <p className="text-[14px] font-semibold text-[var(--mg-label)]">{error ?? 'Сделка не найдена'}</p>
      <div className="mt-2 flex items-center gap-3">
        {error && !/Нет доступа|не найдена/.test(error) && <button onClick={load} className={BTN}>Повторить</button>}
        <Link href={backHref} className="text-[13px] text-[var(--mg-blue)] hover:underline">{inCrm ? '← К воронке' : '← К сделкам'}</Link>
      </div>
    </div>
  )

  const total = money?.value ?? 0

  const backLink = (
      <div className="text-[13px]"><Link href={backHref} className="text-[var(--mg-label3)] hover:text-[var(--mg-label2)]">{inCrm ? '← Воронка' : '← Сделки'}</Link></div>
  )
  // № заказа = номер договора сделки (решение владельца 08.12); вписанный руками — главнее.
  const firstContract = docs?.contracts.length ? [...docs.contracts].sort((a, b) => a.created_at.localeCompare(b.created_at))[0] : null
  const orderNo = deal.order_no || firstContract?.number || null
  const extraContracts = !deal.order_no && docs ? Math.max(0, docs.contracts.length - 1) : 0
  const editForm = (
    <>
        {edit && (
          <div className="mt-3 pt-3 border-t border-[var(--mg-separator)] grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input value={form.client_name} onChange={e => setForm(f => ({ ...f, client_name: e.target.value }))} placeholder="Клиент"
              className="border border-[var(--mg-separator)] rounded-lg px-3 py-1.5 text-[13px] outline-none focus:border-[var(--mg-tint)]" />
            <input value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} placeholder="Телефон"
              className="border border-[var(--mg-separator)] rounded-lg px-3 py-1.5 text-[13px] outline-none focus:border-[var(--mg-tint)]" />
            <input value={form.order_no} onChange={e => setForm(f => ({ ...f, order_no: e.target.value }))} placeholder={firstContract ? `№ заказа — по умолчанию № договора ${firstContract.number}` : '№ заказа (по умолчанию — № договора)'}
              className="border border-[var(--mg-separator)] rounded-lg px-3 py-1.5 text-[13px] outline-none focus:border-[var(--mg-tint)]" />
            <input value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))} placeholder="Адрес объекта"
              className="border border-[var(--mg-separator)] rounded-lg px-3 py-1.5 text-[13px] outline-none focus:border-[var(--mg-tint)]" />
            <input value={form.amo_lead_id} onChange={e => setForm(f => ({ ...f, amo_lead_id: e.target.value }))} placeholder="ID сделки в AmoCRM (привязать вручную)"
              className="border border-[var(--mg-separator)] rounded-lg px-3 py-1.5 text-[13px] outline-none focus:border-[var(--mg-tint)]" />
            <select value={form.source} onChange={e => setForm(f => ({ ...f, source: e.target.value }))}
              className="border border-[var(--mg-separator)] rounded-lg px-3 py-1.5 text-[13px] outline-none focus:border-[var(--mg-tint)] bg-[var(--mg-surface)]">
              <option value="">Источник не указан</option>
              {SOURCES.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
            {deal.system_of_record === 'app' && <>
              <select value={form.product} onChange={e => setForm(f => ({ ...f, product: e.target.value }))}
                className="border border-[var(--mg-separator)] rounded-lg px-3 py-1.5 text-[13px] outline-none focus:border-[var(--mg-tint)] bg-[var(--mg-surface)]">
                <option value="">Изделие не указано</option>
                {PRODUCTS.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
              <input value={form.price} onChange={e => setForm(f => ({ ...f, price: e.target.value }))} placeholder="Бюджет, ₽" inputMode="numeric"
                className="border border-[var(--mg-separator)] rounded-lg px-3 py-1.5 text-[13px] outline-none focus:border-[var(--mg-tint)]" />
            </>}
            <div className="sm:col-span-2">
              <button onClick={save} disabled={saving}
                className="text-[13px] font-semibold px-4 py-2 rounded-lg bg-[var(--mg-tint)] text-[var(--mg-onTint)] hover:opacity-90 disabled:opacity-40">
                {saving ? 'Сохраняю…' : 'Сохранить'}
              </button>
            </div>
          </div>
        )}
    </>
  )
  // Шапка карточки в CRM: № заказа над именем, этап — полоса прогресса, дальше поля списком (как в amo).
  const stageIdx = funnelStages && deal.stage ? funnelStages.indexOf(deal.stage) : -1
  const stagePct = deal.won_at ? 100 : funnelStages && stageIdx >= 0 ? Math.round((stageIdx / Math.max(1, funnelStages.length - 1)) * 100) : null
  const row = (k: string, children: React.ReactNode) => (
    <div key={k} className="grid grid-cols-[96px_minmax(0,1fr)] gap-2 py-1.5 text-[13px]"><dt className="text-[var(--mg-label3)]">{k}</dt><dd className="min-w-0 break-words">{children}</dd></div>
  )
  // Анкета: на компьютере — в шапке слева, на телефоне — первой во вкладке «Сделка».
  const crmDetails = (
    <dl>
      {row('Телефон', <>
        {deal.phone && telHref(deal.phone) ? (
          <span className="flex flex-wrap items-center gap-1.5">
            <a href={telHref(deal.phone)!} className="font-medium hover:underline">{formatPhone(deal.phone)}</a>
            <CallButton dealId={deal.id} phone={deal.phone} />
          </span>
        ) : <span className="text-[var(--mg-label3)]">не указан</span>}
      </>)}
      {row('Адрес', <>{deal.address || <span className="text-[var(--mg-label3)]">не указан</span>}</>)}
      {row('Изделие', <>{deal.product || <span className="text-[var(--mg-label3)]">не указано</span>}</>)}
      {row('Сумма', <><span className="font-semibold tabular-nums">{fmt(total)}</span></>)}
      {!!money && money.value > 0 && (
        row('Оплачено', <>
          <span className="tabular-nums">{fmt(money.paid)}</span>
          {money.remaining > 0 ? <span className="text-[var(--mg-orange)]"> · остаток {fmt(money.remaining)}</span> : <span className="text-[var(--mg-green)]"> · закрыто</span>}
        </>)
      )}
      {row('Источник', <>{deal.source ? sourceLabel(deal.source) : <span className="text-[var(--mg-label3)]">не указан</span>}</>)}
      {row('Создана', <><span className="text-[var(--mg-label2)]">{date(deal.created_at)}{deal.created_by_name ? ` · ${deal.created_by_name}` : ''}</span></>)}
    </dl>
  )
  const crmHeader = (
    <div className="rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)]">
      <div className="px-4 pt-3.5 pb-3">
        <div className="flex items-center justify-between gap-2">
          <button onClick={() => { setEdit(true); setMTab('deal') }} title="Вписать или исправить № заказа"
            className={orderNo ? 'text-left tabular-nums' : 'text-[12px] text-[var(--mg-orange)]'}>
            {orderNo
              ? <><span className="text-[16px] font-bold tracking-[.3px] text-[var(--mg-label)]">{orderNo}</span>{extraContracts ? <span className="ml-1.5 text-[11.5px] text-[var(--mg-label3)]">ещё договоров: {extraContracts}</span> : null}</>
              : docs ? 'Указать № заказа' : '…'}
          </button>
          <button onClick={() => { setPickedManager(deal.manager_id ?? ''); setEdit(v => !v); setMTab('deal') }} className="text-[12px] text-[var(--mg-blue)] hover:underline">{edit ? 'Отмена' : 'Изменить'}</button>
        </div>
        <h1 className="mt-0.5 text-[19px] font-semibold leading-tight text-[var(--mg-label)]">{deal.client_name || 'Без имени'}</h1>
        <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[13px]">
          <span className="text-[var(--mg-label2)]">Ответственный</span>
          {edit && assignees.length > 0 ? (
            <select aria-label="Ответственный за сделку" value={pickedManager}
              onChange={e => setPickedManager(e.target.value)}
              className="max-w-full rounded-lg border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-2 py-1">
              {!assignees.some(a => a.id === deal.manager_id) &&
                <option value={deal.manager_id ?? ''} disabled>{deal.manager?.name || 'Выберите сотрудника'}</option>}
              {assignees.map(a => <option key={a.id} value={a.id}>{a.name || 'Сотрудник без имени'}</option>)}
            </select>
          ) : <strong>{deal.manager?.name || (deal.manager_id ? 'Сотрудник без имени' : 'Не назначен')}</strong>}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1">
          {stage && <span className={`rounded px-1.5 py-px text-[11px] font-semibold ${TONE[stage.tone]}`}>{stage.label}</span>}
          {(deal.tags ?? []).map(t => <span key={t} className="rounded bg-[var(--mg-fill2)] px-1.5 py-px text-[11px] text-[var(--mg-label2)]">{t}</span>)}
          {deal.archived_at && <span className="rounded bg-[var(--mg-orangeBg)] px-1.5 py-px text-[11px] font-semibold text-[var(--mg-orange)]">В архиве</span>}
          {deal.lost_at && <span className="rounded bg-[var(--mg-redBg)] px-1.5 py-px text-[11px] font-semibold text-[var(--mg-red)]">Отказ · {deal.lost_reason}</span>}
        </div>
        {/* Телефон: номер, звонок и сумма — сразу под именем; анкета целиком во вкладке «Сделка». */}
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 xl:hidden">
          {deal.phone && telHref(deal.phone)
            ? <><a href={telHref(deal.phone)!} className="text-[14px] font-medium tabular-nums">{formatPhone(deal.phone)}</a><CallButton dealId={deal.id} phone={deal.phone} /></>
            : <span className="text-[13px] text-[var(--mg-label3)]">телефон не указан</span>}
          <span className="ml-auto text-[14px] font-semibold tabular-nums">{fmt(total)}</span>
          {!!money && money.value > 0 && money.remaining > 0 && <span className="w-full text-right text-[12px] tabular-nums text-[var(--mg-orange)]">остаток {fmt(money.remaining)}</span>}
        </div>
      </div>

      {/* Этап — прогресс по воронке: 0 % новая заявка … 100 % продано. */}
      <div className="border-t border-[var(--mg-separator)] px-4 py-3">
        <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
          <span className="text-[var(--mg-label3)]">Этап</span>
          {stagePct != null && <span className="tabular-nums font-semibold">{stagePct} %</span>}
        </div>
        {deal.system_of_record === 'app' && funnelStages
          ? <FunnelStage deal={deal} stages={funnelStages} onChanged={load} compact />
          : <div className="mt-0.5 font-medium">{deal.stage || stage?.label || '—'}</div>}
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--mg-fill)]">
          <div className={`h-full rounded-full transition-[width] ${deal.lost_at ? 'bg-[var(--mg-red)]' : deal.won_at ? 'bg-[var(--mg-green)]' : 'bg-[var(--mg-blue)]'}`} style={{ width: `${deal.lost_at ? 100 : stagePct ?? 0}%` }} />
        </div>
      </div>

      <div className="border-t border-[var(--mg-separator)] px-4 py-1.5 max-xl:hidden">{crmDetails}</div>
      {edit && <div className="border-t border-[var(--mg-separator)] px-4 pb-3 [&>div]:!grid-cols-1">{editForm}</div>}
    </div>
  )
  const headerCard = (
      <div className="rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] px-5 py-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-[20px] font-semibold text-[var(--mg-label)]">{deal.client_name || 'Без имени'}</h1>
              {stage && <span className={`text-[11px] font-semibold px-1.5 py-px rounded ${TONE[stage.tone]}`}>{stage.label}</span>}
              {deal.source && <span className="text-[11px] font-semibold px-1.5 py-px rounded bg-[var(--mg-fill2)] text-[var(--mg-label2)]">{sourceLabel(deal.source)}</span>}
              {deal.archived_at && <span className="text-[11px] font-semibold px-1.5 py-px rounded bg-[var(--mg-orangeBg)] text-[var(--mg-orange)]">В архиве</span>}
              {deal.lost_at && <span className="text-[11px] font-semibold px-1.5 py-px rounded bg-[var(--mg-redBg)] text-[var(--mg-red)]">Отказ · {deal.lost_reason}</span>}
            </div>
            <p className="text-[13px] text-[var(--mg-label2)] mt-0.5 flex items-center gap-2 flex-wrap">
              {deal.phone && telHref(deal.phone) ? (
                <>
                  <a href={telHref(deal.phone)!} className="text-[var(--mg-label)] font-medium hover:underline">{formatPhone(deal.phone)}</a>
                  <CallButton dealId={deal.id} phone={deal.phone} />
                  <a href={waHref(deal.phone)!} target="_blank" rel="noopener noreferrer"
                    className="text-[11px] font-semibold px-2 py-0.5 rounded-md border border-[var(--mg-separator)] text-[var(--mg-label2)] hover:border-[var(--mg-green)] hover:text-[var(--mg-green)] transition-colors">WhatsApp</a>
                </>
              ) : <span>телефон не указан</span>}
              {deal.address && <span>· {deal.address}</span>}
            </p>
            <p className="text-[11px] text-[var(--mg-label3)] mt-0.5">
              создана {date(deal.created_at)}{deal.created_by_name ? ` · ${deal.created_by_name}` : ''}
              {deal.amo_lead_id ? ` · Amo: ${deal.amo_lead_id}` : ''}
            </p>
            {deal.system_of_record === 'app' && funnelStages && (
              <FunnelStage deal={deal} stages={funnelStages} onChanged={load} />
            )}
          </div>
          <div className="flex w-full items-baseline gap-x-3 gap-y-0.5 flex-wrap border-t border-[var(--mg-separator)] pt-2 sm:block sm:w-auto sm:border-0 sm:pt-0 sm:text-right">
            <p className="text-[20px] font-semibold tabular-nums text-[var(--mg-label)]">{fmt(total)}</p>
            {/* План и факт рядом: раньше «поступило» было во вкладке, а сколько
                должен по договору — нигде. */}
            {!!money && money.value > 0 && (
              <p className="text-[11px] text-[var(--mg-label3)] mt-0.5">
                оплачено {fmt(money.paid)}{money.remaining > 0 ? ` · остаток ${fmt(money.remaining)}` : ' · закрыто'}
              </p>
            )}
            <button onClick={() => setEdit(v => !v)} className="ml-auto text-[12px] text-[var(--mg-blue)] hover:underline sm:ml-0 sm:mt-1">
              {edit ? 'Отмена' : 'Изменить'}
            </button>
          </div>
        </div>

        {editForm}
      </div>
  )
  const partActions = (
    <>

      {/* Действия по сделке — документы и замер делаются отсюда, клиент уже подставлен. */}
      <div className={`flex flex-wrap gap-1.5 ${inCrm ? 'max-xl:-mx-3 max-xl:flex-nowrap max-xl:overflow-x-auto max-xl:px-3 max-xl:pb-1 max-xl:[&>*]:shrink-0' : ''}`}>
        {/* Расчёт В ЭТУ сделку: калькулятор получает её id, сохранённый расчёт
            привязывается сюда, а не разбирается авто-правилом по телефону. */}
        <Link href={`/calculator/build?deal=${id}`}
          className={`${BTN} max-md:h-8 font-semibold`}>
          Новый расчёт
        </Link>
        <button onClick={makeKp} disabled={calcs.length === 0}
          className={`${BTN_PRI} max-md:h-8 font-semibold`}>
          Сделать КП
        </button>
        {/* Договор — из КП этой сделки (клиент и сумма подставятся); есть договор — открыть его. */}
        <Link href={docs?.contracts[0] ? `/contracts?edit=${docs.contracts[0].id}`
            : docs?.kps[0] ? newContractHref(id, docs.kps[0].id, { name: deal.client_name, phone: deal.phone })
            : '/contracts'}
          className={`${BTN} max-md:h-8`}>
          Договор
        </Link>
        <button onClick={() => setMeasureForm(f => f ? null : { kind: priorMeasure ? 'repeat' : 'new', address: deal.address ?? '', scope: '', visit_price: '', payer: '', measurer_fee: '', notes: '' })}
          disabled={measuring}
          className={`${BTN} max-md:h-8`}>
          Отправить на замер
        </button>
        <button onClick={loadKpCandidates} disabled={kpBusy}
          className={`${BTN} max-md:h-8`}>
          Подтянуть КП
        </button>
        {deal.lost_at ? (
          <button onClick={unLost}
            className={`${BTN} max-md:h-8`}>
            Вернуть в работу
          </button>
        ) : (
          <button onClick={() => setLostOpen(v => !v)}
            className={`${BTN} max-md:h-8 text-[var(--mg-red)]`}>
            Отказ
          </button>
        )}
        <button onClick={toggleArchive} disabled={archiving}
          className={`${BTN_GHOST} max-md:h-8 ml-auto`}>
          {deal.archived_at ? 'Вернуть из архива' : 'В архив'}
        </button>
      </div>

      {/* Заявка на замер: адрес, что мерить, цена выезда и гонорар замерщика — сразу здесь. */}
      {measureForm && (
        <div className="bg-[var(--mg-surface)] border border-[var(--mg-tint)] rounded-lg px-5 py-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[13px] font-semibold text-[var(--mg-label)]">Заявка на замер</p>
            <button onClick={() => setMeasureForm(null)} className="text-[12px] text-[var(--mg-label3)] hover:text-[var(--mg-label)]">Закрыть</button>
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap gap-2">
              {([['new', 'Новый — объект, где ещё не были'], ['repeat', 'Повторный — доснять или перемерить']] as const).map(([k, label]) => (
                <button key={k} type="button" onClick={() => setMeasureForm(f => f ? { ...f, kind: k } : f)}
                  className={`text-[12px] rounded-lg px-3 py-1.5 border ${measureForm.kind === k ? 'bg-[var(--mg-tint)] text-[var(--mg-onTint)] border-[var(--mg-tint)]' : 'bg-[var(--mg-surface)] border-[var(--mg-separator)] text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)]'}`}>{label}</button>
              ))}
            </div>
            <p className="text-[11px] text-[var(--mg-label3)]">
              {priorMeasure
                ? `В этой сделке уже был замер${priorMeasure.scheduled_at ? ` ${date(priorMeasure.scheduled_at)}` : ''} — повторный привяжется к нему.`
                : 'В этой сделке замеров ещё не было.'} Новые и повторные считаются раздельно.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {([
              ['address', 'Адрес объекта *', 'Город, улица, дом, квартира', 'sm:col-span-2'],
              ['visit_price', 'Выезд, ₽', '2500', ''],
              ['payer', 'Кто платит за выезд', 'клиент на объекте / компания / в договоре', ''],
              ['measurer_fee', 'Гонорар замерщика, ₽', 'пусто — как выезд', ''],
              ['notes', 'Примечание', 'через кого связь, домофон, время', ''],
            ] as const).map(([k, label, ph, span]) => (
              <label key={k} className={`block ${span}`}>
                <span className="text-[11px] font-semibold text-[var(--mg-label2)] block mb-1">{label}</span>
                <input value={measureForm[k]} onChange={e => setMeasureForm(f => f ? { ...f, [k]: e.target.value } : f)} placeholder={ph}
                  inputMode={k === 'visit_price' || k === 'measurer_fee' ? 'numeric' : undefined}
                  className="w-full rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] px-3 py-2 text-[13px] outline-none focus:border-[var(--mg-tint)]" />
              </label>
            ))}
            <label className="block sm:col-span-2">
              <span className="text-[11px] font-semibold text-[var(--mg-label2)] block mb-1">Что мерить — каждое изделие с новой строки</span>
              <textarea value={measureForm.scope} onChange={e => setMeasureForm(f => f ? { ...f, scope: e.target.value } : f)} rows={3}
                placeholder={'Душевая перегородка\nЗеркало с подсветкой'}
                className="w-full rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] px-3 py-2 text-[13px] outline-none focus:border-[var(--mg-tint)] resize-y" />
            </label>
          </div>
          {!(deal.address || '').trim() && measureForm.address.trim() && (
            <p className="text-[11px] text-[var(--mg-label3)]">Адрес запишется и в сделку.</p>
          )}
          <button onClick={sendMeasure} disabled={measuring || !measureForm.address.trim()}
            className="text-[13px] font-semibold px-4 py-2 rounded-lg bg-[var(--mg-tint)] text-[var(--mg-onTint)] hover:opacity-90 disabled:opacity-40">
            {measuring ? 'Отправляю…' : 'Отправить на замер'}
          </button>
        </div>
      )}

      {/* Выбор свободного КП. Сначала совпавшие по телефону/имени, иначе последние. */}
      {kpPick && (
        <div className="bg-[var(--mg-surface)] border border-[var(--mg-tint)] rounded-lg px-5 py-4">
          <div className="flex items-center justify-between gap-3 mb-2">
            <p className="text-[13px] font-semibold text-[var(--mg-label)]">Какое КП привязать к сделке</p>
            <button onClick={() => setKpPick(null)} className="text-[12px] text-[var(--mg-label3)] hover:text-[var(--mg-label)]">Закрыть</button>
          </div>
          {kpPick.length === 0 ? (
            <p className="text-[12px] text-[var(--mg-label3)]">Свободных КП нет — все уже привязаны к сделкам.</p>
          ) : (
            <div className="divide-y divide-[var(--mg-separator)]">
              {kpPick.map(k => (
                <div key={k.id} className="py-2 flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <p className="text-[13px] text-[var(--mg-label)] truncate">
                      {k.number} · {k.client_name || 'без имени'}{k.client_phone ? ` · ${formatPhone(k.client_phone)}` : ''}
                    </p>
                    <p className="text-[11px] text-[var(--mg-label3)]">{date(k.created_at)} · {fmt(Number(k.total) || 0)}{k.manager_name ? ` · ${k.manager_name}` : ''}</p>
                  </div>
                  <button onClick={() => attachKp(k.id)} disabled={kpBusy}
                    className="text-[12px] font-semibold px-3 py-1.5 rounded-lg bg-[var(--mg-tint)] text-[var(--mg-onTint)] hover:opacity-90 disabled:opacity-40">
                    Привязать
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {lostOpen && !deal.lost_at && (
        <div className="bg-[var(--mg-surface)] border border-[var(--mg-tint)] rounded-lg px-5 py-4">
          <p className="text-[13px] font-semibold text-[var(--mg-label)] mb-2">Почему отказ?</p>
          <div className="flex flex-wrap gap-1.5">
            {LOSS_REASONS.map(r => (
              <button key={r} onClick={() => markLost(r)}
                className="text-[12.5px] px-3 py-1.5 rounded-lg border border-[var(--mg-separator)] text-[var(--mg-label)] hover:border-[var(--mg-tint)] transition-colors">
                {r}
              </button>
            ))}
          </div>
          <p className="text-[11.5px] text-[var(--mg-label3)] mt-2">Сделка уйдёт с доски в «Отказы» вместе с причиной. Вернуть можно в любой момент.</p>
        </div>
      )}
    </>
  )
  const partTop = (<>{headerCard}{partActions}</>)
  const partNext = (
    <>
      {/* Что дальше: обещание перезвонить + о чём договорились. Доска умеет
          сказать «тишина 12 дней», но не «обещал перезвонить в понедельник». */}
      <div className="rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] px-5 py-4 space-y-3">
        <DealTasks dealId={deal.id} closed={!!deal.lost_at || !!deal.won_at} onChanged={load} />
        <p className="pt-1 text-[12px] font-semibold uppercase tracking-wider text-[var(--mg-label3)]">Заметки</p>
        <div className="flex items-start gap-2">
          <textarea value={noteText} onChange={e => setNoteText(e.target.value)} rows={2}
            placeholder="О чём договорились, что обещали, что мешает купить"
            className="flex-1 border border-[var(--mg-separator)] rounded-lg px-3 py-2 text-[13px] outline-none focus:border-[var(--mg-tint)] resize-y" />
          <button onClick={addNote} disabled={noteBusy || !noteText.trim()}
            className="text-[13px] font-semibold px-4 py-2 rounded-lg bg-[var(--mg-tint)] text-[var(--mg-onTint)] hover:opacity-90 disabled:opacity-40">
            {noteBusy ? '…' : 'Записать'}
          </button>
        </div>

        {loadErr.notes && <LoadError what="записи по сделке" reason={loadErr.notes} className="" />}
        {notes.length > 0 && (
          <div className="divide-y divide-[var(--mg-separator)]">
            {notes.map(n => (
              <div key={n.id} className="py-2">
                <p className="text-[13px] text-[var(--mg-label)] whitespace-pre-wrap">{n.text}</p>
                <p className="text-[11px] text-[var(--mg-label3)] mt-0.5">{date(n.created_at)}{n.author_name ? ` · ${n.author_name}` : ''}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
  const partBottom = (
    <>
      {/* Заявки с сайтов: состав из 3D-конструктора открывается «Расчётом», у квиза — текст заявки. */}
      {siteLeads.length > 0 && (
        <div className="rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] px-5 py-3 space-y-1.5">
          <p className="text-[11px] uppercase tracking-wide text-[var(--mg-label3)] font-semibold">Заявки с сайта — {siteLeads.length}</p>
          {siteLeads.map(l => (
            <div key={l.id} className="flex items-center justify-between gap-3 text-[13px]">
              <span className="text-[var(--mg-label)] min-w-0 whitespace-pre-line">{l.line ?? l.note ?? 'состав не передан'}<span className="text-[var(--mg-label3)]"> · {l.source === 'site-pro' ? 'mglass.pro, квиз · ' : ''}{date(l.created_at)}</span></span>
              {l.line && (
                <Link href={`/calculator/build?lead=${l.id}`}
                  className="shrink-0 text-[12px] font-medium px-2.5 py-1 rounded-lg border border-[var(--mg-tint)] text-[var(--mg-label)] hover:bg-[var(--mg-fill2)]">
                  Открыть в «Расчёте»
                </Link>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Другие сделки этого клиента: у одного человека может быть несколько объектов. */}
      {!inCrm && siblings.length > 0 && (
        <div className="rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] px-5 py-3">
          <p className="text-[11px] uppercase tracking-wide text-[var(--mg-label3)] font-semibold mb-1.5">Другие сделки клиента — {siblings.length}</p>
          <div className="flex flex-wrap gap-1.5">
            {siblings.map(sb => (
              <Link key={sb.id} href={`${dealBase}/${sb.id}`}
                className="text-[12px] px-2.5 py-1 rounded-lg border border-[var(--mg-separator)] text-[var(--mg-label)] hover:border-[var(--mg-tint)] transition-colors">
                {sb.address || sb.client_name || `сделка #${sb.id}`}
                <span className="text-[var(--mg-label3)]"> · {date(sb.created_at)}{sb.archived_at ? ' · архив' : ''}</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Замер — состояние возвращается сюда через deal_id; файл прикладывается тут же. */}
      {loadErr.docs && (
        <div className="rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)]">
          <LoadError what="документы и замер" reason={loadErr.docs} />
        </div>
      )}
      {docs && docs.measures.length > 0 && (
        <div className="rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] px-5 py-4 space-y-2">
          {docs.measures.map(m => {
            const st = MEASURE_STATUS[m.status] ?? { label: m.status, tone: 'bg-[var(--mg-fill2)] text-[var(--mg-label2)]' }
            return (
              <div key={m.id} className="space-y-1.5">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className={`text-[12px] font-semibold px-1.5 py-px rounded ${st.tone}`}>{st.label}{m.is_repeat ? ' · повторный' : ''}</span>
                  <span className="text-[11px] text-[var(--mg-label3)]">
                    {m.scheduled_at ? `на ${date(m.scheduled_at)}` : date(m.created_at)}{m.measurer_name ? ` · ${m.measurer_name}` : ''}
                  </span>
                </div>
                {m.scope && <p className="text-[12px] text-[var(--mg-label2)] whitespace-pre-line">{m.scope}</p>}
                <p className="text-[12px] text-[var(--mg-label2)]">
                  Выезд {Number(m.visit_price) > 0 ? `${Number(m.visit_price).toLocaleString('ru-RU')} ₽` : 'цена не указана'}
                  {m.actual_price != null && <> → <b className="text-[var(--mg-label)]">{Number(m.actual_price).toLocaleString('ru-RU')} ₽</b>{m.price_note ? ` (замерщик: ${m.price_note})` : ''}</>}
                  {m.visit_payment && <> · {PAYMENT_LABEL[m.visit_payment]}</>}
                </p>
                {m.result_note && <p className="text-[12px] text-[var(--mg-label)] whitespace-pre-line">Итог замера: {m.result_note}</p>}
                {m.status === 'cancelled' && m.cancel_reason && <p className="text-[12px] text-[var(--mg-label2)]">Почему отменён: {m.cancel_reason}{m.cancelled_by_name ? ` — ${m.cancelled_by_name}` : ''}</p>}
                {Array.isArray(m.photos) && m.photos.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {m.photos.map((u, i) => (
                      <a key={i} href={u} target="_blank" rel="noopener noreferrer" className="text-[12px] text-[var(--mg-blue)] hover:underline">файл {i + 1}</a>
                    ))}
                  </div>
                )}
                <label className="inline-block text-[12px] text-[var(--mg-blue)] hover:underline cursor-pointer">
                  + приложить файл замера
                  <input type="file" accept="image/*,application/pdf" className="hidden"
                    onChange={e => { const f = e.target.files?.[0]; if (f) attachMeasure(m.id, f); e.target.value = '' }} />
                </label>
              </div>
            )
          })}
        </div>
      )}

      {/* Вкладки */}
      <div id="deal-document-tabs" className={`border-b border-[var(--mg-separator)] ${inCrm ? 'grid grid-cols-4' : 'flex gap-0.5'}`}>
        {([['calcs', `Расчёты (${calcs.length})`], ['docs', `${inCrm ? 'Докум.' : 'Документы'}${docs ? ` (${docs.kps.length + docs.contracts.length})` : ''}`], ['money', 'Деньги'], ...(inCrm ? [['orders', `Заказы (${siblings.length + 1})`] as const] : [])] as const).map(([k, label]) => (
          <button key={k} onClick={() => openTab(k)}
            className={`whitespace-nowrap ${inCrm ? "px-1 text-[12.5px]" : "px-4 text-[13px]"} py-2 -mb-px border-b-2 transition-colors ${tab === k ? 'border-[var(--mg-tint)] text-[var(--mg-label)] font-semibold' : 'border-transparent text-[var(--mg-label3)] hover:text-[var(--mg-label2)]'}`}>
            {inCrm ? (() => { const m = /^(.*?) \((\d+)\)$/.exec(label); return m ? <>{m[1]}<span className="ml-1 text-[11px] font-normal text-[var(--mg-label3)]">{m[2]}</span></> : label })() : label}
          </button>
        ))}
      </div>

      {/* Все заказы этого клиента (сделки с тем же телефоном): у одного человека бывает несколько объектов. */}
      {tab === 'orders' && (
        <div className="rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] divide-y divide-[var(--mg-separator)]">
          <div className="px-4 py-2.5 text-[13px]">
            <div className="font-medium">{orderNo ? `Заказ № ${orderNo}` : 'Эта сделка'} <span className="text-[11px] font-normal text-[var(--mg-label3)]">· открыта</span></div>
            <div className="text-[12px] text-[var(--mg-label3)]">{deal.address || 'адрес не указан'} · {date(deal.created_at)}</div>
          </div>
          {siblings.map(sb => (
            <Link key={sb.id} href={`${dealBase}/${sb.id}`} className="block px-4 py-2.5 text-[13px] hover:bg-[var(--mg-fill2)]">
              <div className="font-medium">{sb.address || sb.client_name || `Сделка #${sb.id}`}</div>
              <div className="text-[12px] text-[var(--mg-label3)]">{date(sb.created_at)}{sb.archived_at ? ' · архив' : ''}</div>
            </Link>
          ))}
          {siblings.length === 0 && <p className="px-4 py-2.5 text-[12.5px] text-[var(--mg-label3)]">Других заказов у клиента нет.</p>}
        </div>
      )}

      {tab === 'calcs' && (
        <div className="rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] overflow-hidden">
          {calcs.length === 0 ? (
            <p className="px-5 py-4 text-[13px] text-[var(--mg-label3)]">Пока нет расчётов по этой сделке.</p>
          ) : (
            <div className="divide-y divide-[var(--mg-separator)]">
              {calcs.map((c, i) => (
                <div key={c.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[13px] text-[var(--mg-label)]">{PRODUCT[c.product_type] ?? c.product_type}</span>
                      <span className="text-[10px] text-[var(--mg-label3)] bg-[var(--mg-fill2)] px-1.5 py-0.5 rounded">{CALC_STATUS[c.status] ?? c.status}</span>
                      {i === 0 && calcs.length > 1 && <span className="text-[10px] text-[var(--mg-label3)]">первичный</span>}
                      {c.parent_calc_id && <span className="text-[10px] text-[var(--mg-blue)]">пересчёт</span>}
                    </div>
                    <p className="text-[11px] text-[var(--mg-label3)] mt-0.5">{date(c.created_at)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-[13px] font-semibold tabular-nums text-[var(--mg-label)] whitespace-nowrap">{fmt(Number(c.final_price) || 0)}</span>
                    {c.product_type === 'quick' && (
                      <button onClick={() => reopenQuick(c)} className="text-[12px] text-[var(--mg-blue)] hover:underline whitespace-nowrap">Открыть</button>
                    )}
                    <button onClick={() => detach(c.id)} title="Убрать из сделки" className="text-[var(--mg-label3)] hover:text-[var(--mg-red)]">✕</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'docs' && (
        <div className="space-y-4">
          {docs && (
            <DealDocuments
              dealId={id}
              client={{ name: deal.client_name, phone: deal.phone }}
              kps={docs.kps} contracts={docs.contracts} invoices={invoices} money={money}
              won={!!deal.won_at}
              canMakeKp={calcs.length > 0}
              onMakeKp={makeKp}
              onIssueInvoice={() => { setTab('money'); setInvOpen(true) }}
            />
          )}
          {/* Передача сметчику: пакет из CRM → смета от ИП (40% / 30%) → черновик КП в этой сделке. */}
          <DealSmeta dealId={id} onKp={() => { loadDocs(); loadFiles() }} />
          {docs && (docs.kps.length + docs.contracts.length) > 0 && (
            <p className="text-[12px] font-semibold text-[var(--mg-label3)] uppercase tracking-wider px-1">Все версии</p>
          )}
          <div className="rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] overflow-hidden divide-y divide-[var(--mg-separator)]">
            {docs === null ? (loadErr.docs ? <LoadError what="документы" reason={loadErr.docs} /> : <p className="px-5 py-4 text-[13px] text-[var(--mg-label3)]">Загрузка…</p>)
            : (docs.kps.length === 0 && docs.contracts.length === 0) ? (
              <p className="px-5 py-4 text-[13px] text-[var(--mg-label3)]">Пока нет документов. Нажмите «Сделать КП» — клиент и позиции подставятся из сделки.</p>
            ) : (
              <>
                {docs.kps.map(d => (
                  <div key={`kp${d.id}`} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div><span className="text-[13px] text-[var(--mg-label)]">КП №{d.number}</span>
                      <p className="text-[11px] text-[var(--mg-label3)]">{date(d.created_at)} · {DOC_STATUS[d.status] ?? d.status}{d.manager_name ? ` · ${d.manager_name}` : ''}</p></div>
                    <div className="flex items-center gap-3">
                      <span className="text-[13px] font-semibold tabular-nums">{fmt(Number(d.total) || 0)}</span>
                      <Link href={`/kp/${d.id}/print`} className="text-[12px] text-[var(--mg-label2)] hover:underline whitespace-nowrap">Открыть</Link>
                      {/* Итоговое КП — правкой этого (не заново): откроется на редактирование. */}
                      <Link href={`/kp?edit=${d.id}`} className="text-[12px] text-[var(--mg-blue)] hover:underline whitespace-nowrap">Изменить</Link>
                    </div>
                  </div>
                ))}
                {/* Счёт — не отдельная запись, а вторая вкладка печати договора.
                    Без явной ссылки менеджер ищет его в документах и не находит. */}
                {docs.contracts.map(d => (
                  <div key={`c${d.id}`} className="px-5 py-3 flex items-center justify-between gap-3 flex-wrap">
                    <div><span className="text-[13px] text-[var(--mg-label)]">Договор №{d.number}</span>
                      <p className="text-[11px] text-[var(--mg-label3)]">{date(d.created_at)} · {DOC_STATUS[d.status] ?? d.status}{d.kp_id ? ` · из КП` : ''}</p></div>
                    <span className="flex items-center gap-3">
                      <Link href={`/contracts/${d.id}/print`} className="text-[12px] text-[var(--mg-blue)] hover:underline">Договор</Link>
                      <Link href={`/contracts/${d.id}/print?doc=invoice`} className="text-[12px] text-[var(--mg-blue)] hover:underline">Счёт</Link>
                      <Link href={`/contracts/${d.id}/print?doc=act`} className="text-[12px] text-[var(--mg-blue)] hover:underline">Акт</Link>
                      <span className="text-[13px] font-semibold tabular-nums">{fmt(Number(d.total) || 0)}</span>
                    </span>
                  </div>
                ))}
              </>
            )}
          </div>

          {/* Чертёж и файлы сделки — видны менеджеру (и цеху по роли). */}
          <div className="rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] overflow-hidden">
            <div className="px-5 py-3 border-b border-[var(--mg-separator)] flex items-center justify-between">
              <p className="text-[12px] font-semibold text-[var(--mg-label3)] uppercase tracking-wider">Чертёж и файлы</p>
              <label className="text-[12px] text-[var(--mg-blue)] hover:underline cursor-pointer">
                + приложить
                <input type="file" accept="image/*,application/pdf" className="hidden"
                  onChange={e => { const f = e.target.files?.[0]; if (f) uploadFile(f); e.target.value = '' }} />
              </label>
            </div>
            {loadErr.files ? <LoadError what="файлы" reason={loadErr.files} />
            : files === null ? <p className="px-5 py-4 text-[13px] text-[var(--mg-label3)]">Загрузка…</p>
            : files.length === 0 ? <p className="px-5 py-4 text-[13px] text-[var(--mg-label3)]">Файлов нет. Приложите чертёж — он будет виден в сделке.</p>
            : (
              <div className="divide-y divide-[var(--mg-separator)]">
                {files.map(f => (
                  <div key={f.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <a href={f.url} target="_blank" rel="noopener noreferrer" className="text-[13px] text-[var(--mg-blue)] hover:underline truncate">
                      {f.name || 'файл'}
                    </a>
                    <div className="flex items-center gap-3">
                      <span className="text-[11px] text-[var(--mg-label3)] whitespace-nowrap">{date(f.created_at)}{f.uploaded_by_name ? ` · ${f.uploaded_by_name}` : ''}</span>
                      <button onClick={() => deleteFile(f.id)} title="Удалить" className="text-[var(--mg-label3)] hover:text-[var(--mg-red)]">✕</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'money' && (
        <>
        {/* Счета: отдельная запись со своим номером и суммой. Статус «оплачен»
            выводится из привязанных оплат, а не ставится галочкой. */}
        <div className="rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] overflow-hidden mb-4">
          <div className="px-5 py-3 border-b border-[var(--mg-separator)] flex items-center justify-between gap-3">
            <p className="text-[12px] font-semibold text-[var(--mg-label3)] uppercase tracking-wider">Счета</p>
            <button onClick={() => setInvOpen(v => !v)}
              className="text-[12.5px] font-semibold px-3 py-1.5 rounded-lg border border-[var(--mg-tint)] text-[var(--mg-label)] hover:bg-[var(--mg-tint)] hover:text-[var(--mg-onTint)] transition-colors">
              {invOpen ? 'Отмена' : '+ Выставить счёт'}
            </button>
          </div>

          {invOpen && (
            <div className="px-5 py-3 bg-[var(--mg-fill2)] border-b border-[var(--mg-separator)] grid grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_auto] gap-2 items-end">
              <div>
                <label className="block text-[10px] text-[var(--mg-label3)] mb-1">За что</label>
                <select value={invForm.purpose} onChange={e => setInvForm(f => ({ ...f, purpose: e.target.value }))}
                  className="w-full border border-[var(--mg-separator)] rounded-lg px-3 py-1.5 text-[13px] bg-[var(--mg-surface)] outline-none focus:border-[var(--mg-tint)]">
                  {Object.entries(INVOICE_PURPOSE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-[var(--mg-label3)] mb-1">Сумма, ₽</label>
                <input value={invForm.amount} onChange={e => setInvForm(f => ({ ...f, amount: e.target.value }))} inputMode="numeric"
                  placeholder={money?.remaining ? String(money.remaining) : '0'}
                  className="w-full border border-[var(--mg-separator)] rounded-lg px-3 py-1.5 text-[13px] tabular-nums outline-none focus:border-[var(--mg-tint)]" />
              </div>
              <div>
                <label className="block text-[10px] text-[var(--mg-label3)] mb-1">Оплатить до</label>
                <input type="date" value={invForm.due_at} onChange={e => setInvForm(f => ({ ...f, due_at: e.target.value }))}
                  className="w-full border border-[var(--mg-separator)] rounded-lg px-3 py-1.5 text-[13px] outline-none focus:border-[var(--mg-tint)]" />
              </div>
              <button onClick={createInvoice} disabled={invBusy || !(Number(String(invForm.amount).replace(/[^\d.]/g, '')) > 0)}
                className="text-[13px] font-semibold px-4 py-2 rounded-lg bg-[var(--mg-tint)] text-[var(--mg-onTint)] hover:opacity-90 disabled:opacity-40">
                {invBusy ? '…' : 'Выставить'}
              </button>
            </div>
          )}

          {loadErr.invoices ? <LoadError what="счета" reason={loadErr.invoices} />
          : invoices.length === 0 ? (
            <p className="px-5 py-4 text-[13px] text-[var(--mg-label3)]">Счетов нет. Выставьте счёт на предоплату, остаток или монтаж — оплата будет закрывать его.</p>
          ) : (
            <div className="divide-y divide-[var(--mg-separator)]">
              {invoices.map(inv => (
                <div key={inv.id} className="px-5 py-3 flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <p className="text-[13px] text-[var(--mg-label)]">
                      Счёт {inv.number} · {INVOICE_PURPOSE[inv.purpose] ?? inv.purpose}
                      {inv.state === 'paid' && <span className="ml-2 text-[11px] font-semibold px-1.5 py-px rounded bg-[var(--mg-greenBg)] text-[var(--mg-green)]">оплачен</span>}
                      {inv.state === 'cancelled' && <span className="ml-2 text-[11px] font-semibold px-1.5 py-px rounded bg-[var(--mg-fill2)] text-[var(--mg-label2)]">отменён</span>}
                      {inv.state === 'issued' && inv.due_at && inv.due_at < new Date().toISOString().slice(0, 10) && (
                        <span className="ml-2 text-[11px] font-semibold px-1.5 py-px rounded bg-[var(--mg-redBg)] text-[var(--mg-red)]">просрочен</span>
                      )}
                    </p>
                    <p className="text-[11px] text-[var(--mg-label3)]">
                      от {date(inv.issued_at)}{inv.due_at ? ` · оплатить до ${date(inv.due_at)}` : ''}
                      {inv.paid > 0 && inv.state !== 'paid' ? ` · оплачено ${fmt(inv.paid)} из ${fmt(inv.amount)}` : ''}
                    </p>
                  </div>
                  <span className="flex items-center gap-3">
                    <span className="text-[13px] font-semibold tabular-nums text-[var(--mg-label)]">{fmt(inv.amount)}</span>
                    {inv.state === 'issued' && (
                      <button onClick={() => cancelInvoice(inv.id)} className="text-[12px] text-[var(--mg-label3)] hover:text-[var(--mg-red)]">отменить</button>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] overflow-hidden">
          {/* Оплаты прямо на сделке. Сумма свободная (не из %), отметок одного вида может
              быть несколько, дата — поступления денег (не записи). */}
          <div className="px-5 py-3 border-b border-[var(--mg-separator)] flex items-center justify-between">
            <p className="text-[12px] font-semibold text-[var(--mg-label3)] uppercase tracking-wider">Оплаты</p>
            {/* План и факт рядом: «поступило» без «сколько должен» не отвечает на
                главный вопрос — сколько ещё ждать с клиента. */}
            {money && money.value > 0 ? (
              <p className="text-[12.5px] tabular-nums text-[var(--mg-label2)]">
                по договору <b className="text-[var(--mg-label)]">{fmt(money.value)}</b> · оплачено {fmt(money.paid)}
                {money.remaining > 0
                  ? <> · остаток <b className="text-[var(--mg-orange)]">{fmt(money.remaining)}</b></>
                  : <span className="text-[var(--mg-green)]"> · закрыто</span>}
              </p>
            ) : payments && payments.length > 0 ? (
              <p className="text-[13px] font-semibold tabular-nums text-[var(--mg-label)]">
                поступило {fmt(payments.reduce((s, p) => s + (Number(p.amount) || 0), 0))}
              </p>
            ) : null}
          </div>

          {loadErr.payments ? <LoadError what="оплаты" reason={loadErr.payments} />
          : payments === null ? <p className="px-5 py-4 text-[13px] text-[var(--mg-label3)]">Загрузка…</p>
          : payments.length === 0 ? <p className="px-5 py-4 text-[13px] text-[var(--mg-label3)]">Оплат пока нет. Отметьте предоплату, остаток или остаток за монтаж ниже.</p>
          : (
            <div className="divide-y divide-[var(--mg-separator)]">
              {payments.map(p => (
                <div key={p.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div>
                    <span className="text-[13px] text-[var(--mg-label)]">{payLabel(p.kind)}</span>
                    <p className="text-[11px] text-[var(--mg-label3)]">
                      {date(p.paid_at)}{p.entered_by_name ? ` · ${p.entered_by_name}` : ''}
                      {/* Видно, какой счёт закрыла оплата — иначе счета и деньги живут порознь. */}
                      {p.invoice_id && invoices.find(i => i.id === p.invoice_id)
                        ? ` · счёт ${invoices.find(i => i.id === p.invoice_id)!.number}` : ''}
                      {methodLabel(p.method) ? ` · ${methodLabel(p.method)}` : ''}
                      {p.contract_id && clientContracts.find(c => c.id === p.contract_id)
                        ? ` · договор №${clientContracts.find(c => c.id === p.contract_id)!.number}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-[13px] font-semibold tabular-nums text-[var(--mg-label)]">{fmt(Number(p.amount) || 0)}</span>
                    <button onClick={() => deletePayment(p.id)} title="Удалить" className="text-[var(--mg-label3)] hover:text-[var(--mg-red)]">✕</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Добавить оплату */}
          <div className={`px-5 py-3 border-t border-[var(--mg-separator)] bg-[var(--mg-fill2)] grid gap-2 items-end ${inCrm ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-[1fr_1fr_auto_auto]'}`}>
            <div>
              <label className="block text-[10px] text-[var(--mg-label3)] mb-1">Вид</label>
              <select value={payForm.kind} onChange={e => setPayForm(f => ({ ...f, kind: e.target.value }))}
                className="w-full border border-[var(--mg-separator)] rounded-lg px-3 py-1.5 text-[13px] bg-[var(--mg-surface)] outline-none focus:border-[var(--mg-tint)]">
                {PAY_KIND.map(k => <option key={k.key} value={k.key}>{k.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-[var(--mg-label3)] mb-1">Сумма, ₽</label>
              <input value={payForm.amount} onChange={e => setPayForm(f => ({ ...f, amount: e.target.value }))} inputMode="numeric" placeholder="0"
                className="w-full border border-[var(--mg-separator)] rounded-lg px-3 py-1.5 text-[13px] tabular-nums outline-none focus:border-[var(--mg-tint)]" />
            </div>
            <div>
              <label className="block text-[10px] text-[var(--mg-label3)] mb-1">Как поступили</label>
              <select value={payForm.method} onChange={e => setPayForm(f => ({ ...f, method: e.target.value }))}
                className="w-full border border-[var(--mg-separator)] rounded-lg px-3 py-1.5 text-[13px] bg-[var(--mg-surface)] outline-none focus:border-[var(--mg-tint)]">
                {PAY_METHOD.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
              </select>
            </div>
            {/* По какому договору: у одного клиента их бывает несколько — оплата гасит конкретный. */}
            <div>
              <label className="block text-[10px] text-[var(--mg-label3)] mb-1">По договору</label>
              <select value={payForm.contract_id} onChange={e => setPayForm(f => ({ ...f, contract_id: e.target.value }))}
                className="w-full border border-[var(--mg-separator)] rounded-lg px-3 py-1.5 text-[13px] bg-[var(--mg-surface)] outline-none focus:border-[var(--mg-tint)]">
                <option value="">{clientContracts.length ? 'Не выбран' : 'Договоров нет'}</option>
                {clientContracts.map(c => <option key={c.id} value={c.id}>№{c.number} · {Math.round(Number(c.total) || 0).toLocaleString('ru-RU')} ₽{c.deal_id !== deal.id ? ' · другая сделка' : ''}</option>)}
              </select>
            </div>
            {/* Какой счёт закрывает эта оплата. Без счёта — просто деньги по сделке. */}
            {invoices.some(i => i.state === 'issued') && (
              <div className="sm:col-span-2">
                <label className="block text-[10px] text-[var(--mg-label3)] mb-1">По счёту</label>
                <select value={payForm.invoice_id} onChange={e => setPayForm(f => ({ ...f, invoice_id: e.target.value }))}
                  className="w-full border border-[var(--mg-separator)] rounded-lg px-3 py-1.5 text-[13px] bg-[var(--mg-surface)] outline-none focus:border-[var(--mg-tint)]">
                  <option value="">Без счёта</option>
                  {invoices.filter(i => i.state === 'issued').map(i => (
                    <option key={i.id} value={i.id}>{i.number} · {INVOICE_PURPOSE[i.purpose] ?? i.purpose} · остаток {Math.round(i.remaining).toLocaleString('ru-RU')} ₽</option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-[10px] text-[var(--mg-label3)] mb-1">Дата поступления</label>
              <input type="date" value={payForm.paid_at} onChange={e => setPayForm(f => ({ ...f, paid_at: e.target.value }))}
                className="w-full border border-[var(--mg-separator)] rounded-lg bg-[var(--mg-surface)] px-3 py-1.5 text-[13px] outline-none focus:border-[var(--mg-tint)]" />
            </div>
            <button onClick={addPayment} disabled={payingSave || !(Number(String(payForm.amount).replace(/[^\d.]/g, '')) > 0)}
              className="text-[13px] font-semibold px-4 py-2 rounded-lg bg-[var(--mg-tint)] text-[var(--mg-onTint)] hover:opacity-90 disabled:opacity-40">
              {payingSave ? '…' : 'Сохранить оплату'}
            </button>
          </div>
        </div>
        </>
      )}
    </>
  )

  const quoteVersions = kpVersions && (
    <DealQuoteVersions families={kpVersions}
      describe={c => `№${c.id} · ${PRODUCT[c.product_type] ?? c.product_type} · ${fmt(Number(c.final_price) || 0)} · ${date(c.created_at)}`}
      onCancel={() => setKpVersions(null)} onConfirm={openKpDraft} />
  )

  // В CRM — три колонки, как в amo: слева клиент и сделка (данные, документы, деньги), в середине
  // вся переписка и звонки с примечаниями и строка ввода внизу, справа — ИИ: что обсудили и что дальше.
  if (inCrm) return (
    <div className="flex flex-col gap-3 p-3 xl:grid xl:h-full xl:grid-cols-[minmax(290px,330px)_minmax(0,1fr)_minmax(280px,340px)] xl:gap-0 xl:p-0">
      {/* На телефоне колонки раскладываются (contents) и встают по order: шапка → следующий шаг → вкладки. */}
      <section className="max-xl:contents xl:min-h-0 xl:space-y-3 xl:overflow-y-auto xl:bg-[color-mix(in_srgb,var(--mg-bg)_94%,var(--mg-label))] xl:border-r xl:border-[var(--mg-separator)] xl:p-3">
        <div className="max-xl:order-1">{backLink}</div>
        <div className="max-xl:order-2">{crmHeader}</div>
        <div className={`space-y-3 max-xl:order-5 ${hid('deal')}`}>
          <div className="rounded-[14px] bg-[var(--mg-surface)] px-4 py-1.5 shadow-[var(--mg-shadowCard)] xl:hidden">{crmDetails}</div>
          {partActions}
          {partBottom}
        </div>
      </section>
      <div className="sticky top-0 z-10 -mx-3 bg-[var(--mg-bg)] px-3 py-1.5 max-xl:order-4 xl:hidden">
        <div role="tablist" aria-label="Раздел карточки" className="grid grid-cols-[1.2fr_1fr_1.35fr_.55fr] gap-1 rounded-[10px] bg-[var(--mg-fill)] p-1">
          {([['chat', 'Переписка'], ['deal', 'Сделка'], ['work', 'Дела и файлы'], ['ai', 'ИИ']] as const).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={mTab === k} onClick={() => setMTab(k)}
              className={`min-h-11 rounded-[8px] text-[13px] ${mTab === k ? 'bg-[var(--mg-surface)] font-semibold text-[var(--mg-label)] shadow-[var(--mg-shadowCard)]' : 'text-[var(--mg-label2)]'}`}>{label}</button>
          ))}
        </div>
      </div>
      <section className="max-xl:contents xl:flex xl:min-h-0 xl:flex-col xl:gap-3 xl:bg-[var(--mg-surface)] xl:p-3">
        <div className={`flex flex-col rounded-[14px] bg-[var(--mg-surface)] px-4 py-3 shadow-[var(--mg-shadowCard)] max-xl:order-6 max-xl:h-[62dvh] max-xl:min-h-[320px] xl:min-h-0 xl:flex-1 ${hid('chat')}`}>
          <DealFeed dealId={deal.id} reloadKey={`${deal.updated_at}-${feedVersion}`} notes={notes} fill onContact={onContact} />
        </div>
        <div className={`max-xl:order-7 ${hid('chat')}`}>
          <Composer viewerId={reply.viewerId} clientName={deal.client_name ?? ''} key={deal.id} dealId={deal.id} phone={deal.phone ?? ''} maxEnabled={deal.system_of_record === 'app'} contactId={contactId} sender={reply.sender} canReply={reply.enabled} channels={reply.channels} onSent={() => setFeedVersion(n => n + 1)} channel={channel} setChannel={setChannel} preferred={preferred}
            noteText={noteText} setNoteText={setNoteText} noteBusy={noteBusy} addNote={addNote} />
        </div>
        {loadErr.notes && <div className="max-xl:order-8"><LoadError what="записи по сделке" reason={loadErr.notes} className="" /></div>}
      </section>
      <aside className="max-xl:contents xl:min-h-0 xl:overflow-y-auto xl:bg-[color-mix(in_srgb,var(--mg-bg)_94%,var(--mg-label))] xl:border-l xl:border-[var(--mg-separator)] xl:p-3">
        <div className="max-xl:contents xl:space-y-3">
          <section aria-label="Чертежи и документы" className={`rounded-[14px] bg-[var(--mg-surface)] px-4 py-3 shadow-[var(--mg-shadowCard)] max-xl:order-5 ${hid('work')}`}>
            <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-[var(--mg-label2)]">Чертежи и документы{files && docs && !loadErr.files && !loadErr.docs && <span className="ml-2 tabular-nums">{files.length + docs.kps.length + docs.contracts.length}</span>}</h2>
            <div className="max-h-44 overflow-y-auto text-[13px] text-[var(--mg-blue)]">
              {loadErr.files ? <LoadError what="файлы" reason={loadErr.files} /> : files?.map(f => (
                <a key={f.id} href={f.url} target="_blank" rel="noopener noreferrer" className="mb-1 flex min-h-9 items-center [overflow-wrap:anywhere] rounded-lg bg-[var(--mg-fill2)] px-2.5 py-1.5 font-medium hover:underline">{f.name || 'Файл сделки'} ↗</a>
              ))}
              {loadErr.docs ? <LoadError what="документы" reason={loadErr.docs} /> : <>
                {docs?.kps.map(d => <Link key={d.id} href={`/kp/${d.id}/print`} className="block py-1 hover:underline">КП №{d.number}</Link>)}
                {docs?.contracts.map(d => <Link key={d.id} href={`/contracts/${d.id}/print`} className="block py-1 hover:underline">Договор №{d.number}</Link>)}
              </>}
              {((!files && !loadErr.files) || (!docs && !loadErr.docs)) && <p className="text-[var(--mg-label3)]">Загрузка…</p>}
              {files && docs && !loadErr.files && !loadErr.docs && !files.length && !docs.kps.length && !docs.contracts.length &&
                <p className="text-[var(--mg-label2)]">Чертежи, КП и договоры пока не приложены.</p>}
            </div>
            <button className="mt-2 text-[12px] text-[var(--mg-blue)] hover:underline" onClick={() => {
              setMTab('deal')
              openTab('docs')
              requestAnimationFrame(() => document.getElementById('deal-document-tabs')?.scrollIntoView({ block: 'center' }))
            }}>Все документы сделки →</button>
          </section>
          <div className={`rounded-[14px] bg-[var(--mg-surface)] px-4 py-3 shadow-[var(--mg-shadowCard)] max-xl:order-5 ${hid('work')}`}>
            <DealTasks dealId={deal.id} closed={!!deal.lost_at || !!deal.won_at} onChanged={load} doneCollapsed />
          </div>
          <div className={`max-xl:order-9 ${hid('ai')}`}>
            <DealAiPanel contactId={contactId} stage={deal.won_at ? 'Продано' : deal.lost_at ? 'Отказ' : deal.stage ?? null} />
          </div>
        </div>
      </aside>
      {quoteVersions}
    </div>
  )

  return (
    <div className="p-3 sm:p-6 max-w-3xl mx-auto space-y-4">
      {backLink}
      {partTop}
      {partNext}
      <div className="rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] px-5 py-4">
        <DealFeed dealId={deal.id} reloadKey={`${deal.updated_at}-${feedVersion}`} />
      </div>
      {partBottom}
      {quoteVersions}
    </div>
  )
}

// CRM Р4а: этап воронки у сделки, заведённой в приложении. На телефоне карточку
// не перетащить — этап меняется здесь. Отказ — прежней кнопкой «Отказ».
function FunnelStage({ deal, stages, onChanged, compact }: { deal: Deal; stages: string[]; onChanged: () => void; compact?: boolean }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const current = deal.won_at ? stages[stages.length - 1] : deal.stage ?? ''
  const change = async (to: string) => {
    setBusy(true); setErr(null)
    try {
      const r = await fetch(`/api/crm/deals/${deal.id}/stage`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stage: to }) })
      const j = await r.json()
      if (!r.ok || !j?.ok) {
        setErr(r.status < 500 && j?.error ? j.error : 'Не удалось подтвердить смену этапа.')
        return
      }
      if (j.warning) setErr('Этап изменён, но запись в истории не подтверждена.')
      onChanged()
    } catch {
      setErr('Связь прервалась. Обновите карточку и проверьте этап.')
    } finally { setBusy(false) }
  }
  return (
    <div className={`flex flex-wrap items-center gap-2 text-[12.5px] ${compact ? 'mt-1' : 'mt-2'}`}>
      {!compact && <span className="text-[var(--mg-label3)]">Этап воронки</span>}
      <select aria-label="Этап воронки" value={current} disabled={busy || !!deal.lost_at} onChange={e => change(e.target.value)}
        className={`h-7 rounded-md border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-2 text-[12.5px] disabled:opacity-50 ${compact ? 'w-full font-medium' : ''}`}>
        {!stages.includes(current) && <option value={current}>{current || 'не задан'}</option>}
        {stages.map(s => <option key={s} value={s}>{s}</option>)}
      </select>
      {!compact && (deal.tags ?? []).map(t => <span key={t} className="rounded bg-[var(--mg-fill2)] px-1.5 text-[11px] leading-5 text-[var(--mg-label2)]">{t}</span>)}
      {!compact && deal.product && <span className="text-[var(--mg-label2)]">· {deal.product}</span>}
      {err && <span className="text-[var(--mg-red)]">{err}</span>}
    </div>
  )
}
