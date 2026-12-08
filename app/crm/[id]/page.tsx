'use client'

import { useEffect, useState, useCallback, useMemo } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase-browser'
import { CRM_STAGES, stageProgress, FIRST_STAGE, ASSIGNED_STAGE } from '@/lib/crmStages'
import { FLAGS, FLAG_BY_KEY, type FlagKey } from '@/lib/avito/flags'
import { isAiManager } from '@/lib/avito/botGate'

type Lead = {
  id: number
  source: 'avito' | 'call' | 'whatsapp' | 'site' | 'referral' | 'manual'
  name: string | null; phone: string | null; city: string | null; address: string | null
  order_no: string | null; product: string | null; sizes: string | null; budget: string | null
  est_amount: number | null; est_profit: number | null
  stage: string; qualified: boolean; score: number | null; score_reason: string | null
  flags: Record<string, boolean> | null; readiness: number | null
  heat: 'cold' | 'warm' | 'hot' | null; missing_next: string | null
  manager: string | null; note: string | null
  bot_muted: boolean | null; bot_muted_by: string | null; bot_muted_at: string | null
  status: 'active' | 'won' | 'lost'; lost_reason: string | null
  avito_chat_id: string | null; created_at: string; updated_at: string
}
type Ev = { id: number; lead_id: number; kind: string; text: string; author: string | null; created_at: string; meta?: { record?: string | null; direction?: string; provider?: string; duration?: number } | null }
type ThreadMsg = { id: string; from: 'us' | 'client'; text: string; created: number }
type Task = { id: number; lead_id: number; title: string; kind: string; due_at: string; done: boolean; done_at: string | null; assignee: string | null }

const STAGES = CRM_STAGES
const SOURCE_LABEL: Record<string, string> = {
  avito: 'Авито', call: 'Звонок', whatsapp: 'WhatsApp', site: 'Сайт', referral: 'Рекомендация', manual: 'Вручную',
}

function fmtD(s: string) { return new Date(s).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) }
const RUB = (n: number) => n.toLocaleString('ru-RU')
const TASK_KIND: Record<string, string> = { call: '📞 Звонок', meeting: '🤝 Встреча', measure: '📐 Замер', followup: '🔔 Напоминание', other: '• Другое' }
const HEAT: Record<'cold' | 'warm' | 'hot', { label: string; icon: string; cls: string; bar: string }> = {
  cold: { label: 'Холодный', icon: '🔵', cls: 'bg-slate-100 text-slate-600', bar: 'bg-slate-300' },
  warm: { label: 'В работе бота', icon: '🟡', cls: 'bg-amber-100 text-amber-700', bar: 'bg-amber-400' },
  hot: { label: 'Готов менеджеру', icon: '🟢', cls: 'bg-emerald-100 text-emerald-700', bar: 'bg-emerald-500' },
}

function Field({ label, value, onSave, isNum, placeholder }: {
  label: string; value: string | number | null; onSave: (v: string | number | null) => void; isNum?: boolean; placeholder?: string
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  function start() { setDraft(value == null ? '' : String(value)); setEditing(true) }
  function commit() {
    setEditing(false)
    const nv = isNum ? (draft.trim() === '' ? null : Number(draft.replace(/[^\d.-]/g, ''))) : (draft.trim() || null)
    if (nv !== value) onSave(nv)
  }
  return (
    <div className="flex items-baseline gap-2 py-1.5 border-b border-[#f0f0ec]">
      <span className="text-[11px] text-[#9a9a95] w-[92px] shrink-0">{label}</span>
      {editing ? (
        <input autoFocus value={draft} onChange={e => setDraft(e.target.value)}
          onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setEditing(false) }}
          className="flex-1 text-[13px] border border-[#0071e3] rounded px-2 py-1 outline-none" />
      ) : (
        <button onClick={start} className="flex-1 text-left text-[13px] text-[#111110] hover:bg-[#fafaf9] rounded px-2 py-1 -mx-2">
          {value != null && value !== '' ? String(value) : <span className="text-[#c4c4be]">{placeholder ?? 'указать'}</span>}
        </button>
      )}
    </div>
  )
}

// Мини-калькулятор в карточке: менеджеру не нужно считать вручную (боль «тяжело
// посчитать»). Дёргает детерминированный /api/calc/quick, цену можно записать в лид.
function QuickCalc({ onSave }: { onSave: (amount: number) => void }) {
  const [open, setOpen] = useState(false)
  const [type, setType] = useState<'shower' | 'mirror' | 'loft'>('shower')
  const [w, setW] = useState('')
  const [h, setH] = useState('')
  const [budget, setBudget] = useState(true)
  const [light, setLight] = useState(false)
  const [res, setRes] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function calc() {
    if (!w || !h) { setErr('укажите ширину и высоту (мм)'); return }
    setBusy(true); setErr(''); setRes(null)
    try {
      const options: Record<string, unknown> = {}
      if (budget) options.tier = 'budget'
      if (type === 'mirror' && light) options.hasLighting = true
      const r = await fetch('/api/calc/quick', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, width: Number(w), height: Number(h), options }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'ошибка расчёта')
      setRes(Math.round(d.finalPrice))
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }

  if (!open) return (
    <button onClick={() => setOpen(true)}
      className="mt-2 w-full px-2 py-2 rounded-lg border border-[#e4e4e0] text-[12px] font-semibold text-[#6b6b66] hover:border-[#111110]">
      🧮 Посчитать
    </button>
  )
  const inp = 'border border-[#e4e4e0] rounded-lg px-2 py-1.5 text-[13px] outline-none focus:border-[#111110]'
  return (
    <div className="mt-2 rounded-lg border border-[#e4e4e0] p-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[12px] font-semibold text-[#111110]">🧮 Быстрый расчёт</span>
        <button onClick={() => setOpen(false)} className="text-[11px] text-[#9a9a95]">свернуть</button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <select value={type} onChange={e => setType(e.target.value as typeof type)} className={`${inp} col-span-3 bg-white`}>
          <option value="shower">Душевая (прямая)</option>
          <option value="mirror">Зеркало</option>
          <option value="loft">Лофт-перегородка</option>
        </select>
        <input value={w} onChange={e => setW(e.target.value)} type="number" placeholder="ширина, мм" className={`${inp} col-span-1`} />
        <input value={h} onChange={e => setH(e.target.value)} type="number" placeholder="высота, мм" className={`${inp} col-span-1`} />
        <button onClick={calc} disabled={busy} className="col-span-1 px-2 py-1.5 rounded-lg bg-[#111110] text-white text-[12px] font-semibold disabled:opacity-50">
          {busy ? '…' : 'Считать'}
        </button>
      </div>
      <div className="flex items-center gap-3 text-[12px] text-[#6b6b66]">
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={budget} onChange={e => setBudget(e.target.checked)} className="accent-[#111110]" />эконом</label>
        {type === 'mirror' && <label className="flex items-center gap-1.5"><input type="checkbox" checked={light} onChange={e => setLight(e.target.checked)} className="accent-[#111110]" />с подсветкой</label>}
      </div>
      {err && <p className="text-[11px] text-red-600">{err}</p>}
      {res != null && (
        <div className="flex items-center justify-between rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2">
          <span className="text-[13px] font-bold text-emerald-800">{res.toLocaleString('ru-RU')} ₽</span>
          <button onClick={() => onSave(res)} className="text-[12px] font-semibold text-emerald-700 underline">→ в предв. цену</button>
        </div>
      )}
      <p className="text-[10px] text-[#c4c4be]">Точный авторасчёт — для простых конфигураций; сложные считает производство после замера.</p>
    </div>
  )
}

type MeasureReq = { id: number; address: string | null; scheduled_at: string | null; measurer_name: string | null; status: string }

// Заявка на замер для замерщика (Фаза C): видна, когда бот закрыл лид на замер.
// Создаёт заявку в СУЩЕСТВУЮЩЕМ пуле замерщиков (measure_requests) и линкует на лид —
// это точка передачи заявки от робота человеку. Дальше — /measurer-cabinet, /measure-calendar.
function MeasureRequestBox({ lead }: { lead: Lead }) {
  const sb = useMemo(() => createClient(), [])
  const [reqs, setReqs] = useState<MeasureReq[]>([])
  const [open, setOpen] = useState(false)
  const [addr, setAddr] = useState(lead.address ?? '')
  const [scope, setScope] = useState([lead.product, lead.sizes].filter(Boolean).join(', '))
  const [notes, setNotes] = useState('')
  const [price, setPrice] = useState('2500')
  const [fee, setFee] = useState('')
  const [kind, setKind] = useState<'new' | 'repeat'>('new')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  // Уже был замер по этому лиду — новая заявка по умолчанию повторная и ссылается на него.
  const prior = reqs.find(r => r.status !== 'cancelled') ?? null

  const load = useCallback(async () => {
    const { data } = await sb.from('measure_requests')
      .select('id,address,scheduled_at,measurer_name,status').eq('lead_id', lead.id).order('id', { ascending: false })
    setReqs((data ?? []) as MeasureReq[])
  }, [sb, lead.id])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load() }, [load])

  async function submit() {
    if (!addr.trim()) { setErr('укажите адрес объекта'); return }
    setBusy(true); setErr('')
    try {
      const { data: { user } } = await sb.auth.getUser()
      let mgrName: string | null = null
      if (user) {
        const { data: p } = await sb.from('users').select('name').eq('id', user.id).maybeSingle()
        mgrName = (p as { name: string | null } | null)?.name ?? user.email ?? null
      }
      // Запись заявки — через API: там права и проверка; из браузера таблица закрыта.
      const res = await fetch('/api/measure-requests', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deal_number: lead.order_no, client_name: lead.name || lead.phone || `Лид #${lead.id}`,
          phone: lead.phone, address: addr.trim(), scope: scope.trim() || null,
          notes: notes.trim() || null, visit_price: Number(price.replace(/\s/g, '')) || 0,
          payer: 'клиент (в зачёт заказа)', lead_id: lead.id,
          is_repeat: kind === 'repeat', repeat_of: kind === 'repeat' ? prior?.id ?? null : null,
          // Гонорар замерщика: пусто — равен цене выезда (владелец 01.10).
          measurer_fee: fee.trim() || undefined,
        }),
      })
      const j = await res.json().catch(() => ({})) as { error?: string }
      if (!res.ok) throw new Error(j.error || `Заявка не создана (${res.status})`)
      await sb.from('crm_leads').update({ stage: 'Замер назначен', updated_at: new Date().toISOString() }).eq('id', lead.id)
      await sb.from('crm_lead_events').insert({ lead_id: lead.id, kind: 'system', author: mgrName, text: `📐 Заявка на замер оформлена для замерщика (${addr.trim()})` })
      setOpen(false); setNotes(''); load()
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }

  if (lead.stage !== 'Замер назначен' && reqs.length === 0) return null
  const inp = 'border border-[#e4e4e0] rounded-lg px-2 py-1.5 text-[13px] outline-none focus:border-[#111110]'
  return (
    <div className="mt-3 rounded-lg border border-emerald-300 bg-emerald-50/40 p-3 space-y-2">
      <p className="text-[12px] font-semibold text-emerald-800">📐 Замер (выезд — в зачёт заказа)</p>
      {reqs.map(r => (
        <div key={r.id} className="text-[11px] text-[#111110] rounded-lg bg-white border border-emerald-200 px-2.5 py-1.5">
          <span className="font-semibold">{r.status === 'scheduled' ? '🗓 назначен' : r.status === 'done' ? '✅ выполнен' : r.status === 'cancelled' ? '✖ отменён' : r.status === 'issue' ? '⚠️ сложность' : '🆕 в пуле'}</span>
          {r.scheduled_at ? ` · ${new Date(r.scheduled_at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : ''}
          {r.measurer_name ? ` · ${r.measurer_name}` : ''}{r.address ? ` · ${r.address}` : ''}
        </div>
      ))}
      {!open ? (
        <button onClick={() => { setKind(prior ? 'repeat' : 'new'); setOpen(true) }} className="w-full px-2 py-2 rounded-lg bg-emerald-600 text-white text-[12px] font-semibold hover:bg-emerald-700">
          Сделать заявку на замер для замерщика
        </button>
      ) : (
        <div className="space-y-2">
          <div className="flex gap-1.5">
            {([['new', '📐 Новый'], ['repeat', '🔁 Повторный']] as const).map(([k, label]) => (
              <button key={k} type="button" onClick={() => setKind(k)}
                className={`flex-1 px-2 py-1.5 rounded-lg border text-[12px] ${kind === k ? 'bg-[#111110] text-white border-[#111110]' : 'bg-white border-[#e4e4e0] text-[#4b4b47]'}`}>{label}</button>
            ))}
          </div>
          <input value={addr} onChange={e => setAddr(e.target.value)} placeholder="Адрес объекта *" className={`${inp} w-full`} />
          <input value={scope} onChange={e => setScope(e.target.value)} placeholder="Что мерить (изделие, размеры)" className={`${inp} w-full`} />
          <input value={notes} onChange={e => setNotes(e.target.value)} placeholder="Доступ / парковка / пожелания по времени" className={`${inp} w-full`} />
          <input value={price} onChange={e => setPrice(e.target.value)} type="number" placeholder="Выезд, ₽" className={`${inp} w-full`} />
          <input value={fee} onChange={e => setFee(e.target.value)} type="number" placeholder="Гонорар замерщика, ₽ — пусто: как выезд" className={`${inp} w-full`} />
          {err && <p className="text-[11px] text-red-600">{err}</p>}
          <div className="flex gap-2">
            <button onClick={submit} disabled={busy} className="flex-1 px-2 py-2 rounded-lg bg-emerald-600 text-white text-[12px] font-semibold disabled:opacity-50">{busy ? '…' : 'В пул замерщиков'}</button>
            <button onClick={() => setOpen(false)} className="px-3 py-2 rounded-lg border border-[#e4e4e0] text-[12px] text-[#6b6b66]">Отмена</button>
          </div>
        </div>
      )}
    </div>
  )
}

export default function LeadDetailPage() {
  const params = useParams()
  const id = Number(params.id)
  const sb = createClient()

  const [lead, setLead] = useState<Lead | null>(null)
  const [events, setEvents] = useState<Ev[]>([])
  const [thread, setThread] = useState<ThreadMsg[]>([])
  const [threadLoading, setThreadLoading] = useState(false)
  const [threadErr, setThreadErr] = useState('')
  const [me, setMe] = useState('')
  const [loading, setLoading] = useState(true)
  const [draft, setDraft] = useState('')      // сообщение клиенту
  const [note, setNote] = useState('')        // внутреннее примечание
  const [sending, setSending] = useState(false)
  const [calling, setCalling] = useState(false)
  const [flash, setFlash] = useState('')
  const [managers, setManagers] = useState<string[]>([])
  const [denied, setDenied] = useState(false)
  const [tasks, setTasks] = useState<Task[]>([])
  const [taskTitle, setTaskTitle] = useState('')
  const [taskDue, setTaskDue] = useState('')
  const [taskKind, setTaskKind] = useState('followup')
  const [now, setNow] = useState(0)   // «сейчас» из эффекта (правило чистоты рендера)
  const [saleOpen, setSaleOpen] = useState(false)
  const [saleAmount, setSaleAmount] = useState('')
  const [saleOrderNo, setSaleOrderNo] = useState('')
  const [salePrepay, setSalePrepay] = useState('')
  const [salePay, setSalePay] = useState('Счёт')

  const loadEvents = useCallback(async () => {
    const { data } = await sb.from('crm_lead_events').select('*').eq('lead_id', id).order('id', { ascending: false }).limit(80)
    setEvents((data ?? []) as Ev[])
  }, [sb, id])

  const loadTasks = useCallback(async () => {
    const r = await fetch(`/api/crm/tasks?lead_id=${id}`)
    if (r.ok) { const d = await r.json(); setTasks((d.tasks ?? []) as Task[]) }
  }, [id])

  const loadThread = useCallback(async (l: Lead) => {
    if (l.source !== 'avito' || !l.avito_chat_id) { setThread([]); return }
    setThreadLoading(true); setThreadErr('')
    try {
      const r = await fetch(`/api/avito/thread?lead_id=${l.id}`)
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Ошибка')
      setThread((d.messages ?? []) as ThreadMsg[])
    } catch (e) { setThreadErr((e as Error).message) }
    finally { setThreadLoading(false) }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    const { data: { user } } = await sb.auth.getUser()
    let myName = ''
    let canAll = false
    if (user) {
      const { data: p } = await sb.from('users').select('name,role,can_view_all_deals').eq('id', user.id).maybeSingle()
      const prof = p as { name: string | null; role: string | null; can_view_all_deals: boolean | null } | null
      myName = prof?.name ?? user.email ?? ''
      setMe(myName)
      canAll = ['admin', 'ceo', 'commercial'].includes(prof?.role ?? '') || !!prof?.can_view_all_deals
    }
    const { data } = await sb.from('crm_leads').select('*').eq('id', id).maybeSingle()
    const l = data as Lead | null
    // Изоляция: менеджер без «видит все» открывает только свои назначенные лиды.
    if (l && !canAll && l.manager !== myName) { setDenied(true); setLoading(false); return }
    setLead(l)
    setLoading(false)
    fetch('/api/crm/managers').then(r => r.ok ? r.json() : { managers: [] }).then(d => setManagers(d.managers ?? [])).catch(() => {})
    if (l) { loadEvents(); loadThread(l); loadTasks() }
  }, [sb, id, loadEvents, loadThread, loadTasks])

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load() }, [load])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t) }, [])

  function toast(t: string) { setFlash(t); setTimeout(() => setFlash(''), 2500) }

  async function patch(p: Partial<Lead>, eventText?: string, kind = 'system') {
    await sb.from('crm_leads').update({ ...p, updated_at: new Date().toISOString() }).eq('id', id)
    setLead(l => (l ? { ...l, ...p } : l))
    if (eventText) { await sb.from('crm_lead_events').insert({ lead_id: id, kind, text: eventText, author: me || null }); loadEvents() }
  }

  async function sendToClient() {
    if (!lead || !draft.trim()) return
    setSending(true)
    try {
      const r = await fetch('/api/avito/thread', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lead_id: id, text: draft.trim() }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Ошибка')
      setDraft('')
      await loadThread(lead); loadEvents()
      if (d.tookOver) setLead(l => (l ? { ...l, manager: me } : l))
    } catch (e) { toast('Не отправлено: ' + (e as Error).message) }
    finally { setSending(false) }
  }

  async function addNote() {
    if (!note.trim()) return
    await sb.from('crm_lead_events').insert({ lead_id: id, kind: 'note', text: note.trim(), author: me || null })
    setNote(''); loadEvents()
  }

  async function callClient() {
    if (!lead?.phone) return
    setCalling(true)
    try {
      const r = await fetch('/api/call', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lead_id: id }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Ошибка')
      toast('Звоним — АТС сейчас наберёт вас, затем клиента'); loadEvents()
    } catch (e) { toast('Звонок не удался: ' + (e as Error).message) }
    finally { setCalling(false) }
  }

  async function addTask() {
    if (!taskTitle.trim() || !taskDue) return
    const r = await fetch('/api/crm/tasks', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lead_id: id, title: taskTitle.trim(), kind: taskKind, due_at: new Date(taskDue).toISOString() }),
    })
    if (r.ok) { setTaskTitle(''); setTaskDue(''); loadTasks(); loadEvents() }
    else { const d = await r.json().catch(() => ({})); toast('Не удалось: ' + (d.error || '')) }
  }
  async function completeTask(tid: number) {
    const r = await fetch('/api/crm/tasks', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: tid, done: true }),
    })
    if (r.ok) { loadTasks(); loadEvents() }
  }

  async function markSold() {
    const amount = Number(saleAmount)
    if (!amount || amount <= 0) { toast('Укажи сумму продажи'); return }
    const mgr = lead?.manager && !isAiManager(lead.manager) ? lead.manager : (me || null)
    const r = await fetch('/api/sales', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lead_id: id, amount, order_no: saleOrderNo || lead?.order_no || null, client: lead?.name || lead?.phone || null,
        manager: mgr, prepayment: Number(salePrepay) || 0, payment_method: salePay,
      }),
    })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) { toast('Не удалось: ' + (d.error || '')); return }
    setSaleOpen(false); setSaleAmount(''); setSaleOrderNo(''); setSalePrepay('')
    await patch({ status: 'won' })   // событие «💰 Продано» пишет API продаж
    toast('Продажа записана в «Продажи M-Glass»'); loadEvents()
  }

  if (loading) return <div className="min-h-screen bg-[#f8f8f7] p-6 text-[13px] text-[#9a9a95]">Загрузка…</div>
  if (denied) return (
    <div className="min-h-screen bg-[#f8f8f7] p-6">
      <Link href="/crm/leads" className="text-[13px] text-[#0071e3]">← Воронка</Link>
      <p className="mt-4 text-[14px] text-[#111110]">Этот лид назначен другому менеджеру — доступа нет.</p>
    </div>
  )
  if (!lead) return (
    <div className="min-h-screen bg-[#f8f8f7] p-6">
      <Link href="/crm/leads" className="text-[13px] text-[#0071e3]">← Воронка</Link>
      <p className="mt-4 text-[14px] text-[#111110]">Лид не найден.</p>
    </div>
  )

  const humanHandling = !!lead.manager && !isAiManager(lead.manager)
  const botMuted = !!lead.bot_muted

  return (
    <div className="min-h-screen bg-[#f8f8f7]">
      <div className="max-w-[1200px] mx-auto px-4 py-5">
        {/* Шапка */}
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <div className="flex items-center gap-3">
            <Link href="/crm/leads" className="text-[13px] text-[#0071e3] hover:underline">← Воронка</Link>
            <h1 className="text-[18px] font-semibold text-[#111110]">{lead.qualified && '⭐ '}{lead.name || lead.order_no || `Лид #${lead.id}`}</h1>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#f0f0ec] text-[#6b6b66]">{SOURCE_LABEL[lead.source]}</span>
            {lead.status === 'won' && <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">Сделка</span>}
            {lead.status === 'lost' && <span className="text-[11px] px-2 py-0.5 rounded-full bg-red-100 text-red-600">Отказ</span>}
            {lead.source === 'avito' && lead.avito_chat_id && (
              <a href={`https://www.avito.ru/profile/messenger/channel/${lead.avito_chat_id}`} target="_blank" rel="noopener noreferrer"
                title="Открыть переписку на сайте Авито в новой вкладке"
                className="text-[11px] px-2.5 py-0.5 rounded-full bg-[#e6f4ea] text-emerald-700 font-semibold hover:bg-emerald-100 whitespace-nowrap">
                ↗ Открыть в Авито
              </a>
            )}
          </div>
          {flash && <span className="text-[12px] text-emerald-700">{flash}</span>}
        </div>

        {/* Путь карточки по воронке: слева направо + % до «Успешно реализовано» */}
        {(() => {
          const prog = stageProgress(lead.stage, lead.status)
          const curIdx = CRM_STAGES.indexOf(lead.stage)
          return (
            <div className="mb-4 bg-white border border-[#e4e4e0] rounded-xl px-4 py-3">
              <div className="flex items-center justify-between mb-2 gap-2">
                <span className="text-[12px] font-semibold text-[#111110] truncate">{prog.lost ? 'Не реализовано' : lead.stage}</span>
                <span className={`text-[12px] font-bold shrink-0 ${prog.lost ? 'text-red-500' : 'text-emerald-600'}`}>
                  {prog.lost ? '✖ не реализовано' : <>{prog.percent}% <span className="text-[#9a9a95] font-normal">до «Успешно реализовано»</span></>}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-[#f0f0ec] overflow-hidden">
                <div className={`h-full transition-all ${prog.lost ? 'bg-red-400' : 'bg-emerald-500'}`} style={{ width: `${prog.lost ? 100 : prog.percent}%` }} />
              </div>
              <div className="mt-2 overflow-x-auto pb-1">
                <div className="flex gap-1 min-w-max">
                  {CRM_STAGES.map((s, i) => {
                    const cur = !prog.lost && s === lead.stage
                    const passed = !prog.lost && curIdx >= 0 && i < curIdx
                    return (
                      <button key={s} onClick={() => patch({ stage: s }, `Этап: ${lead.stage} → ${s}`, 'stage')}
                        className={`text-[10px] px-2 py-1 rounded-md whitespace-nowrap transition-colors ${
                          cur ? 'bg-[#111110] text-white font-semibold' : passed ? 'bg-emerald-50 text-emerald-700' : 'bg-[#f0f0ec] text-[#9a9a95] hover:bg-[#e8e8e4]'}`}>
                        {s}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          )
        })()}

        <div className="grid lg:grid-cols-[360px_1fr] gap-4">
          {/* Левая колонка — поля */}
          <div className="bg-white border border-[#e4e4e0] rounded-xl p-4 h-fit">
            {/* Номер заказа — в самом верху */}
            <Field label="Номер заказа" value={lead.order_no} onSave={v => patch({ order_no: v as string | null })} placeholder="0000-0" />

            {/* Ответственный (менеджер по продажам) — ведёт и читает сделку */}
            <div className="py-2 border-b border-[#f0f0ec]">
              <label className="text-[11px] text-[#9a9a95] block mb-1">Ответственный</label>
              <select value={lead.manager ?? ''}
                onChange={e => {
                  const m = e.target.value || null
                  const p: Partial<Lead> = { manager: m }
                  let ev = `Ответственный: ${m || 'снят'}`
                  // Автоперенос «Получена новая заявка» → «Назначен ответственный»
                  if (m && lead.stage === FIRST_STAGE) { p.stage = ASSIGNED_STAGE; ev = `Ответственный: ${m}; этап → ${ASSIGNED_STAGE}` }
                  patch(p, ev, p.stage ? 'stage' : 'system')
                }}
                className="w-full border border-[#e4e4e0] rounded-lg px-2 py-1.5 text-[13px] bg-white">
                <option value="">— не назначен</option>
                <option value="Иван (AI)">Иван (AI) — отвечает бот</option>
                {managers.map(m => <option key={m} value={m}>{m}</option>)}
                {lead.manager && lead.manager !== 'Иван (AI)' && !managers.includes(lead.manager) && (
                  <option value={lead.manager}>{lead.manager}</option>
                )}
              </select>
            </div>

            {/* Этап */}
            <div className="py-2 border-b border-[#f0f0ec]">
              <label className="text-[11px] text-[#9a9a95] block mb-1">Этап</label>
              <select value={lead.stage} onChange={e => patch({ stage: e.target.value }, `Этап: ${lead.stage} → ${e.target.value}`, 'stage')}
                className="w-full border border-[#e4e4e0] rounded-lg px-2 py-1.5 text-[13px] bg-white">
                {STAGES.map(s => <option key={s} value={s}>{s}</option>)}
                {!STAGES.includes(lead.stage) && <option value={lead.stage}>{lead.stage}</option>}
              </select>
            </div>

            <Field label="Имя" value={lead.name} onSave={v => patch({ name: v as string | null })} />
            <Field label="Телефон" value={lead.phone} onSave={v => patch({ phone: v as string | null })} />
            {lead.phone && (
              <button onClick={callClient} disabled={calling}
                className="my-2 w-full px-3 py-2 rounded-lg bg-emerald-600 text-white text-[13px] font-semibold hover:bg-emerald-700 disabled:opacity-50">
                {calling ? 'Звоню…' : '📞 Позвонить'}
              </button>
            )}
            <Field label="Город" value={lead.city} onSave={v => patch({ city: v as string | null })} />
            <Field label="Адрес" value={lead.address} onSave={v => patch({ address: v as string | null })} placeholder="адрес объекта" />
            <Field label="Продукт" value={lead.product} onSave={v => patch({ product: v as string | null })} />
            <Field label="Размеры" value={lead.sizes} onSave={v => patch({ sizes: v as string | null })} />
            <Field label="Бюджет" value={lead.budget} onSave={v => patch({ budget: v as string | null })} />
            <Field label="Предв.цена" value={lead.est_amount} onSave={v => patch({ est_amount: v as number | null })} isNum placeholder="₽" />

            <div className="mt-3 rounded-lg border border-[#e4e4e0] p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[12px] font-semibold text-[#111110]">Готовность заявки</span>
                <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${HEAT[lead.heat ?? 'cold'].cls}`}>
                  {HEAT[lead.heat ?? 'cold'].icon} {HEAT[lead.heat ?? 'cold'].label}
                </span>
              </div>
              <div className="h-2 rounded-full bg-[#eee] overflow-hidden">
                <div className={`h-full ${HEAT[lead.heat ?? 'cold'].bar}`} style={{ width: `${Math.min(100, lead.readiness ?? 0)}%` }} />
              </div>
              <p className="mt-1 mb-2 text-[11px] text-[#9a9a95]">{lead.readiness ?? 0}% собрано</p>
              <ul className="grid grid-cols-2 gap-x-3 gap-y-1">
                {FLAGS.filter(f => f.group === 'core' || f.group === 'support').map(f => {
                  const on = !!lead.flags?.[f.key]
                  return (
                    <li key={f.key} className={`text-[11px] flex items-center gap-1 ${on ? 'text-[#111110]' : 'text-[#c4c4bf]'}`}>
                      <span>{on ? '✅' : '⬜'}</span>
                      <span className={f.isCore ? 'font-medium' : ''}>{f.label}</span>
                    </li>
                  )
                })}
              </ul>
              {lead.missing_next && FLAG_BY_KEY[lead.missing_next as FlagKey] && (
                <p className="mt-2 text-[11px] text-sky-700">🤖 Бот запрашивает: {FLAG_BY_KEY[lead.missing_next as FlagKey].label}</p>
              )}
              {lead.flags && Object.keys(lead.flags).some(k => lead.flags?.[k] && FLAG_BY_KEY[k as FlagKey]?.group === 'disqualify') && (
                <p className="mt-2 text-[11px] text-red-600">⛔ {Object.keys(lead.flags)
                  .filter(k => lead.flags?.[k] && FLAG_BY_KEY[k as FlagKey]?.group === 'disqualify')
                  .map(k => FLAG_BY_KEY[k as FlagKey].label).join(', ')}</p>
              )}
            </div>

            <QuickCalc onSave={n => patch({ est_amount: n }, `🧮 Расчёт: ${n.toLocaleString('ru-RU')} ₽`)} />

            <MeasureRequestBox lead={lead} />

            {lead.score != null && <p className="mt-2 text-[11px] text-[#9a9a95]">Скоринг бота: {lead.score}/100{lead.score_reason ? ` — ${lead.score_reason}` : ''}</p>}

            <div className="flex gap-2 mt-3">
              <button onClick={() => patch({ qualified: !lead.qualified }, lead.qualified ? 'Снят с ключевого' : '⭐ Ключевой этап')}
                className={`flex-1 px-2 py-2 rounded-lg text-[12px] font-semibold border ${lead.qualified ? 'bg-amber-100 text-amber-800 border-amber-300' : 'border-[#e4e4e0] text-[#6b6b66]'}`}>
                ⭐ Ключевой
              </button>
            </div>
            <div className="flex gap-2 mt-2">
              {lead.status === 'active' ? (
                <>
                  <button onClick={() => { setSaleAmount(lead.est_amount != null ? String(Math.round(Number(lead.est_amount))) : ''); setSaleOpen(true) }} className="flex-1 px-2 py-2 rounded-lg bg-emerald-600 text-white text-[12px] font-semibold">💰 Продано</button>
                  <button onClick={() => { const r = prompt('Причина отказа?') ?? ''; patch({ status: 'lost', lost_reason: r || null }, `✖ Отказ${r ? `: ${r}` : ''}`) }} className="flex-1 px-2 py-2 rounded-lg border border-red-200 text-red-600 text-[12px] font-semibold">✖ Отказ</button>
                </>
              ) : (
                <button onClick={() => patch({ status: 'active', lost_reason: null }, '↩ Возвращён в работу')} className="flex-1 px-2 py-2 rounded-lg border border-[#e4e4e0] text-[#6b6b66] text-[12px] font-semibold">↩ Вернуть в работу</button>
              )}
            </div>
            {saleOpen && (
              <div className="mt-2 rounded-lg border border-emerald-300 bg-emerald-50/40 p-3 space-y-2">
                <p className="text-[12px] font-semibold text-[#111110]">💰 Записать продажу</p>
                <div className="grid grid-cols-2 gap-2">
                  <input type="number" value={saleAmount} onChange={e => setSaleAmount(e.target.value)} placeholder="Сумма, ₽ *" className="border border-[#e4e4e0] rounded-lg px-2 py-1.5 text-[13px] outline-none focus:border-[#111110]" />
                  <input type="number" value={salePrepay} onChange={e => setSalePrepay(e.target.value)} placeholder="Предоплата, ₽" className="border border-[#e4e4e0] rounded-lg px-2 py-1.5 text-[13px] outline-none focus:border-[#111110]" />
                  <input value={saleOrderNo} onChange={e => setSaleOrderNo(e.target.value)} placeholder={lead.order_no || '№ заказа'} className="border border-[#e4e4e0] rounded-lg px-2 py-1.5 text-[13px] outline-none focus:border-[#111110]" />
                  <select value={salePay} onChange={e => setSalePay(e.target.value)} className="border border-[#e4e4e0] rounded-lg px-2 py-1.5 text-[13px] bg-white">
                    {['Счёт', 'Наличные', 'Карта', 'Перевод'].map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
                <div className="flex gap-2">
                  <button onClick={markSold} className="flex-1 px-3 py-2 rounded-lg bg-emerald-600 text-white text-[12px] font-semibold">Записать в продажи</button>
                  <button onClick={() => setSaleOpen(false)} className="px-3 py-2 rounded-lg border border-[#e4e4e0] text-[#6b6b66] text-[12px]">Отмена</button>
                </div>
              </div>
            )}
            <p className="mt-3 text-[10px] text-[#c4c4be]">Создан {fmtD(lead.created_at)}</p>
          </div>

          {/* Правая колонка — переписка и примечания */}
          <div className="space-y-4">
            {/* Задачи по лиду (amoCRM-стиль): следующий шаг с дедлайном */}
            <div className="bg-white border border-[#e4e4e0] rounded-xl p-4">
              <p className="text-[13px] font-semibold text-[#111110] mb-2">🗓 Задачи <span className="text-[11px] text-[#9a9a95] font-normal">— следующий шаг по клиенту</span></p>
              <div className="space-y-1.5">
                {tasks.filter(t => !t.done).length === 0 && <p className="text-[12px] text-[#c4c4be]">Открытых задач нет — поставь следующий шаг, чтобы лид не потерялся.</p>}
                {tasks.filter(t => !t.done).map(t => {
                  const overdue = new Date(t.due_at).getTime() < now
                  return (
                    <div key={t.id} className={`flex items-center gap-2 rounded-lg px-3 py-2 text-[12px] ${overdue ? 'bg-red-50' : 'bg-[#f6f8ff]'}`}>
                      <button onClick={() => completeTask(t.id)} title="Выполнено" className="w-5 h-5 rounded-full border border-[#c4c4be] hover:bg-emerald-500 hover:border-emerald-500 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-[#111110] truncate">{TASK_KIND[t.kind] ?? ''} {t.title}</p>
                        <p className={`text-[10px] ${overdue ? 'text-red-600 font-semibold' : 'text-[#9a9a95]'}`}>{overdue ? 'просрочено · ' : ''}{fmtD(t.due_at)}{t.assignee ? ` · ${t.assignee}` : ''}</p>
                      </div>
                    </div>
                  )
                })}
              </div>
              <div className="mt-3 space-y-1.5">
                <input value={taskTitle} onChange={e => setTaskTitle(e.target.value)} placeholder="Что сделать (позвонить, замер…)"
                  className="w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[13px] outline-none focus:border-[#111110]" />
                <div className="flex gap-1.5">
                  <select value={taskKind} onChange={e => setTaskKind(e.target.value)} className="border border-[#e4e4e0] rounded-lg px-2 py-2 text-[12px] bg-white">
                    {Object.entries(TASK_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                  <input type="datetime-local" value={taskDue} onChange={e => setTaskDue(e.target.value)}
                    className="flex-1 min-w-0 border border-[#e4e4e0] rounded-lg px-2 py-2 text-[12px] outline-none focus:border-[#111110]" />
                  <button onClick={addTask} disabled={!taskTitle.trim() || !taskDue} className="px-3 py-2 rounded-lg bg-[#111110] text-white text-[12px] font-semibold disabled:opacity-40">＋</button>
                </div>
              </div>
              {tasks.some(t => t.done) && (
                <details className="mt-2">
                  <summary className="text-[11px] text-[#9a9a95] cursor-pointer">Выполненные ({tasks.filter(t => t.done).length})</summary>
                  <div className="mt-1 space-y-0.5">
                    {tasks.filter(t => t.done).map(t => (
                      <p key={t.id} className="text-[11px] text-[#9a9a95] line-through px-1">{TASK_KIND[t.kind] ?? ''} {t.title} · {fmtD(t.due_at)}</p>
                    ))}
                  </div>
                </details>
              )}
            </div>

            {/* Переписка с клиентом (Авито) */}
            {lead.source === 'avito' && lead.avito_chat_id && (
              <div className="bg-white border border-[#e4e4e0] rounded-xl p-4">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[13px] font-semibold text-[#111110]">💬 Переписка с клиентом · Авито</p>
                  {botMuted || humanHandling ? (
                    <span className="flex items-center gap-2">
                      <span className="text-[10px] text-emerald-700">
                        🔇 Иван молчит{lead.bot_muted_by ? ` · ${lead.bot_muted_by}` : ''}
                      </span>
                      <button
                        onClick={() => patch({ manager: 'Иван (AI)', bot_muted: false, bot_muted_by: null, bot_muted_at: null }, 'Бот включён обратно: отвечает Иван (AI)')}
                        className="text-[10px] px-2 py-0.5 border border-[#e4e4e0] rounded-md text-[#6b6b66] hover:bg-[#f5f5f3]">
                        Вернуть боту
                      </button>
                    </span>
                  ) : (
                    <span className="text-[10px] text-[#9a9a95]">отвечает Иван (AI)</span>
                  )}
                </div>
                <div className="bg-[#fafaf9] rounded-lg p-2 max-h-[46vh] overflow-y-auto space-y-1.5">
                  {threadLoading && <p className="text-[12px] text-[#9a9a95] text-center py-4">Загрузка переписки…</p>}
                  {threadErr && <p className="text-[12px] text-red-600 text-center py-4">{threadErr}</p>}
                  {!threadLoading && !threadErr && thread.length === 0 && <p className="text-[12px] text-[#9a9a95] text-center py-4">Сообщений пока нет.</p>}
                  {thread.map(m => (
                    <div key={m.id} className={`flex ${m.from === 'us' ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[80%] rounded-2xl px-3 py-1.5 text-[13px] whitespace-pre-wrap ${m.from === 'us' ? 'bg-[#111110] text-white' : 'bg-white border border-[#e4e4e0] text-[#111110]'}`}>{m.text}</div>
                    </div>
                  ))}
                </div>
                <div className="flex gap-1.5 mt-2">
                  <input value={draft} onChange={e => setDraft(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && draft.trim() && !sending) sendToClient() }}
                    placeholder="Написать клиенту в Авито…" disabled={sending}
                    className="flex-1 border border-[#e4e4e0] rounded-lg px-3 py-2 text-[13px] outline-none focus:border-[#111110] disabled:opacity-50" />
                  <button onClick={sendToClient} disabled={sending || !draft.trim()} className="px-4 py-2 rounded-lg bg-[#0071e3] text-white text-[13px] font-medium disabled:opacity-40">{sending ? '…' : 'Клиенту'}</button>
                </div>
              </div>
            )}

            {/* Примечания (внутри) + лента */}
            <div className="bg-white border border-[#e4e4e0] rounded-xl p-4">
              <p className="text-[13px] font-semibold text-[#111110] mb-2">📝 Примечания и история <span className="text-[11px] text-[#9a9a95] font-normal">— клиент не видит</span></p>
              <div className="flex gap-1.5">
                <input value={note} onChange={e => setNote(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && note.trim()) addNote() }}
                  placeholder="Примечание по лиду… (Enter)" className="flex-1 border border-[#e4e4e0] rounded-lg px-3 py-2 text-[13px] outline-none focus:border-[#111110]" />
                <button onClick={addNote} disabled={!note.trim()} className="px-3 py-2 rounded-lg border border-[#e4e4e0] text-[#6b6b66] text-[13px] disabled:opacity-40">＋</button>
              </div>
              <div className="mt-3 space-y-1.5 max-h-[40vh] overflow-y-auto">
                {events.map(ev => {
                  const isMsg = ev.kind === 'message'
                  const isClient = isMsg && ev.text.startsWith('КЛИЕНТ:')
                  const tone = ev.kind === 'note' ? 'bg-amber-50' : ev.kind === 'call' ? 'bg-blue-50' : isMsg ? (isClient ? 'bg-[#f2f2f0]' : 'bg-[#eef5ff]') : 'bg-[#fafaf9]'
                  return (
                    <div key={ev.id} className={`text-[12px] rounded-lg px-3 py-1.5 ${tone}`}>
                      <p className="text-[#111110] whitespace-pre-wrap">{ev.text}</p>
                      {ev.kind === 'call' && ev.meta?.record && (
                        <audio controls preload="none" src={ev.meta.record} className="mt-1 h-8 w-full max-w-[280px]" />
                      )}
                      <p className="text-[10px] text-[#9a9a95]">{ev.author ?? ''} · {fmtD(ev.created_at)}</p>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
