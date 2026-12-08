'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { createClient } from '@/lib/supabase-browser'
import { SkeletonTable } from '@/components/ui/Skeleton'
import { busyThatDay, splitOrderNos } from '@/lib/installations/installers'
import { FAULT_CAUSES, causeLabel, faultProblem, type FaultCause } from '@/lib/installations/faults'

// Монтажи — одно окно отдела реализации: выезд бригады по устоявшейся форме компании,
// копия в чат монтажной группы одним нажатием, ссылка в Google Календарь, статусы
// назначен/закрыт. С 15.10 сюда перенесены выезды из Google Календаря офиса (source
// 'gcal', docs/installations/MONTAGE_ROUTE.md): у заказа бывает несколько выездов —
// этапы, доделки, рекламации, — поэтому вид выезда виден на карточке и в сводке месяца.

type Crew = { id: number; name: string; members: string | null; active: boolean }
type Inst = {
  id: number
  order_no: string
  title: string | null
  client_name: string | null
  phone: string | null
  address: string | null
  entry_note: string | null
  scheduled_date: string | null
  time_from: string | null
  time_to: string | null
  contact_before: string | null
  crew_id: number | null
  amount: number | null
  order_total: number | null
  comment: string | null
  status: 'planned' | 'done' | 'canceled' | 'unfinished'   // unfinished — монтажник отметил в кабинете
  result_note: string | null
  closed_by: string | null
  closed_at: string | null
  created_by: string | null
  created_at: string
  source: 'app' | 'gcal'
  kind: Kind
  crew_members: string[] | null
  amount_note: string | null
  fault_cause: FaultCause | null   // причина доделки/рекламации; у выездов из календаря может быть пусто
  fault_note: string | null
}

type SyncState = { lastCardDate: string | null; lastOkAt: string | null; lastError: string | null; lastErrorAt: string | null }

// Перенос идёт каждые 2 часа: успеха больше шести часов нет — считаем, что встал.
// «Ошибки нет» само по себе не доказательство: крон может быть не включён вовсе.
const syncStale = (s: SyncState) =>
  !s.lastOkAt || Date.now() - Date.parse(s.lastOkAt) > 6 * 3600_000
  || Boolean(s.lastError && s.lastErrorAt && (!s.lastOkAt || Date.parse(s.lastErrorAt) > Date.parse(s.lastOkAt)))
const whenLabel = (iso: string | null) => {
  if (!iso) return '—'
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000)
  if (mins < 2) return 'только что'
  if (mins < 60) return `${mins} мин назад`
  const h = Math.round(mins / 60)
  return h < 24 ? `${h} ч назад` : new Date(iso).toLocaleDateString('ru-RU')
}

type Kind = 'install' | 'claim' | 'rework' | 'stage'
const KIND: Record<Kind, { label: string; cls: string } | null> = {
  install: null,
  claim:  { label: 'Рекламация', cls: 'bg-red-50 text-red-700' },
  rework: { label: 'Доделка',    cls: 'bg-amber-50 text-amber-800' },
  stage:  { label: 'Этап',       cls: 'bg-[#f0f0ec] text-[#6b6b66]' },
}
const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь']
const shiftMonth = (ym: string, d: number) => {
  const [y, m] = ym.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1 + d, 1))
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`
}
const monthEnd = (ym: string) => new Date(Date.parse(shiftMonth(ym, 1) + '-01T00:00:00Z') - 86400000).toISOString().slice(0, 10)

const TODAY = new Date().toISOString().slice(0, 10)
const RUB = (n: number) => Math.round(n).toLocaleString('ru-RU')
const dayLabel = (d: string) => {
  if (d === TODAY) return 'Сегодня'
  const date = new Date(d + 'T00:00:00')
  const tomorrow = new Date(new Date(TODAY + 'T00:00:00').getTime() + 86400000).toISOString().slice(0, 10)
  const label = date.toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', weekday: 'long', day: 'numeric', month: 'long' })
  return (d === tomorrow ? 'Завтра · ' : '') + label.charAt(0).toUpperCase() + label.slice(1)
}

const EMPTY_FORM = {
  order_no: '', title: '', client_name: '', phone: '', address: '', entry_note: '',
  scheduled_date: '', time_from: '', time_to: '', contact_before: 'за 30 минут',
  crew_id: '' as string, amount: '', order_total: '', comment: '',
  kind: 'install' as Kind, people: [] as string[],
  fault_cause: '' as FaultCause | '', fault_note: '',
}

// Текст заявки для чата монтажной группы — та же форма, что компания шлёт руками
function chatText(i: Inst, crewName: string | null): string {
  const dt = i.scheduled_date ? dayLabel(i.scheduled_date) : ''
  const window = [i.time_from, i.time_to].filter(Boolean).join('–')
  const lines = [
    `#${i.order_no}${i.title ? ` ${i.title}` : ''}`,
    [dt, window].filter(Boolean).join(' ⋅ '),
    '',
    `Номер заказа: #${i.order_no}`,
    (i.crew_members?.length ? i.crew_members.join(', ') : crewName) ? `Бригада: ${i.crew_members?.length ? i.crew_members.join(', ') : crewName}` : null,
    KIND[i.kind] ? `Вид: ${KIND[i.kind]!.label}` : null,
    i.fault_cause ? `Причина: ${causeLabel(i.fault_cause)}${i.fault_note ? ` (${i.fault_note})` : ''}` : null,
    i.title ? `Изделие: ${i.title}` : null,
    i.client_name ? `ФИО: ${i.client_name}` : null,
    i.address ? `Адрес: ${i.address}` : null,
    i.entry_note ? `Пропуск: ${i.entry_note}` : null,
    i.phone ? `Телефон: ${i.phone}` : null,
    i.amount != null ? `Сумма монтажа: ${RUB(Number(i.amount))}` : null,
    i.contact_before ? `Связаться с клиентом: ${i.contact_before}` : null,
    i.comment ? `Комментарий: ${i.comment}` : null,
  ].filter(x => x !== null)
  return lines.join('\n')
}

function gcalUrl(i: Inst, crewName: string | null): string {
  const d = (i.scheduled_date ?? TODAY).replaceAll('-', '')
  const t1 = (i.time_from ?? '10:00').replace(':', '') + '00'
  const t2 = (i.time_to ?? (i.time_from ? `${String(Number(i.time_from.slice(0, 2)) + 1).padStart(2, '0')}${i.time_from.slice(2)}` : '11:00')).replace(':', '') + '00'
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: `#${i.order_no}${i.title ? ` ${i.title}` : ''}`,
    dates: `${d}T${t1}/${d}T${t2}`,
    details: chatText(i, crewName),
    location: i.address ?? '',
  })
  return `https://calendar.google.com/calendar/render?${p.toString()}`
}

export default function InstallationsPage() {
  const sb = createClient()
  const [crews, setCrews] = useState<Crew[]>([])
  const [insts, setInsts] = useState<Inst[]>([])
  const [loading, setLoading] = useState(true)
  const [form, setForm] = useState({ ...EMPTY_FORM })
  const [editId, setEditId] = useState<number | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [me, setMe] = useState<string>('')
  const [filterCrew, setFilterCrew] = useState<'all' | number>('all')
  const [filterStatus, setFilterStatus] = useState<'active' | 'done' | 'all'>('all')
  const [month, setMonth] = useState(TODAY.slice(0, 7))
  const [newCrew, setNewCrew] = useState('')
  const [crewsOpen, setCrewsOpen] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [sync, setSync] = useState<SyncState | null>(null)
  // Люди для выезда — справочник «Монтажники»: по этим именам выезд виден в кабинете монтажника.
  const [installers, setInstallers] = useState<{ id: number; name: string }[]>([])
  useEffect(() => {
    void fetch('/api/installer/names').then(r => r.ok ? r.json() : []).then(d => setInstallers(Array.isArray(d) ? d : [])).catch(() => {})
  }, [])

  // Голосовой ввод заявки: зажал → надиктовал → поля заполнились сами
  // (Whisper → Claude, /api/installations/parse-voice). Заполняются только
  // ПУСТЫЕ поля — ручной ввод не затирается.
  const [recState, setRecState] = useState<'idle' | 'rec' | 'busy'>('idle')
  const recRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])

  async function voiceStart() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4'
      const rec = new MediaRecorder(stream, { mimeType: mime })
      chunksRef.current = []
      rec.ondataavailable = e => { if (e.data.size > 0) chunksRef.current.push(e.data) }
      rec.onstop = async () => {
        stream.getTracks().forEach(t => t.stop())
        const blob = new Blob(chunksRef.current, { type: mime })
        if (blob.size < 2000) { setRecState('idle'); return }
        setRecState('busy')
        const fd = new FormData()
        fd.append('audio', blob, mime.includes('mp4') ? 'note.mp4' : 'note.webm')
        const r = await fetch('/api/installations/parse-voice', { method: 'POST', body: fd })
        const d = await r.json().catch(() => ({}))
        setRecState('idle')
        if (!r.ok) { flash(d.error ?? 'Не разобралось — попробуй ещё раз'); return }
        const f = (d.fields ?? {}) as Record<string, unknown>
        const str = (v: unknown) => (v == null ? '' : String(v))
        setForm(prev => ({
          ...prev,
          order_no:       prev.order_no       || str(f.order_no).replace(/^#/, ''),
          title:          prev.title          || str(f.title),
          client_name:    prev.client_name    || str(f.client_name),
          phone:          prev.phone          || str(f.phone),
          address:        prev.address        || str(f.address),
          entry_note:     prev.entry_note     || str(f.entry_note),
          scheduled_date: prev.scheduled_date || (/^\d{4}-\d{2}-\d{2}$/.test(str(f.scheduled_date)) ? str(f.scheduled_date) : ''),
          time_from:      prev.time_from      || (/^\d{2}:\d{2}$/.test(str(f.time_from)) ? str(f.time_from) : ''),
          time_to:        prev.time_to        || (/^\d{2}:\d{2}$/.test(str(f.time_to)) ? str(f.time_to) : ''),
          contact_before: str(f.contact_before) || prev.contact_before,
          amount:         prev.amount         || (f.amount != null ? String(f.amount) : ''),
          order_total:    prev.order_total    || (f.order_total != null ? String(f.order_total) : ''),
          comment:        prev.comment        || str(f.comment),
        }))
        const n = Object.values(f).filter(v => v != null && v !== '').length
        flash(`Заполнено полей из голоса: ${n} — проверь и сохрани`)
      }
      rec.start()
      recRef.current = rec
      setRecState('rec')
    } catch { flash('Нет доступа к микрофону') }
  }
  function voiceStop() { recRef.current?.stop() }

  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(null), 1800) }

  // Предзаполнение из карточки заказа/КП: /installations?order_no&client_name&…
  // Открываем форму сразу заполненной. window.location вместо useSearchParams —
  // чтобы не тянуть Suspense-границу в client-компонент.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const sp = new URLSearchParams(window.location.search)
    const keys = ['order_no', 'client_name', 'phone', 'address', 'order_total', 'title'] as const
    if (!keys.some(k => sp.get(k))) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- разовое предзаполнение из URL после маунта (window нет на сервере)
    setForm(f => ({
      ...f,
      order_no:    sp.get('order_no')    ?? f.order_no,
      client_name: sp.get('client_name') ?? f.client_name,
      phone:       sp.get('phone')       ?? f.phone,
      address:     sp.get('address')     ?? f.address,
      order_total: sp.get('order_total') ?? f.order_total,
      title:       sp.get('title')       ?? f.title,
    }))
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFormOpen(true)
  }, [])

  // Граница данных календаря: по какую дату перенесены выезды и жив ли перенос.
  // Без неё пустой месяц читается как «выездов не было» (так и вышло с 26.10 по 30.11).
  useEffect(() => {
    void fetch('/api/installations/sync-state')
      .then(r => r.ok ? r.json() : null)
      .then(d => setSync(d as SyncState | null))
      .catch(() => {})
  }, [])

  const load = useCallback(async () => {
    try {
      const { data: { user } } = await sb.auth.getUser()
      if (user) {
        const { data: p } = await sb.from('users').select('name').eq('id', user.id).maybeSingle()
        setMe((p as { name: string | null } | null)?.name ?? user.email ?? '')
      }
      // Месяц целиком плюс недели на его краях — сводка «на этой неделе» не обрывается 1-го числа
      const from = new Date(Date.parse(month + '-01T00:00:00Z') - 7 * 86400000).toISOString().slice(0, 10)
      const to = new Date(Date.parse(monthEnd(month) + 'T00:00:00Z') + 7 * 86400000).toISOString().slice(0, 10)
      const [{ data: cs }, { data: rows }] = await Promise.all([
        sb.from('installation_crews').select('*').order('name'),
        sb.from('installations').select('*')
          .or(`and(scheduled_date.gte.${from},scheduled_date.lte.${to}),scheduled_date.is.null`)
          .order('scheduled_date', { ascending: true, nullsFirst: false })
          .order('time_from', { ascending: true }),
      ])
      setCrews((cs ?? []) as Crew[])
      setInsts((rows ?? []) as Inst[])
    } finally { setLoading(false) }
  }, [sb, month])
  useEffect(() => { void load() }, [load])

  const crewName = (id: number | null) => crews.find(c => c.id === id)?.name ?? null

  function openCreate() { setForm({ ...EMPTY_FORM }); setEditId(null); setFormOpen(true) }
  function openEdit(i: Inst) {
    setForm({
      order_no: i.order_no, title: i.title ?? '', client_name: i.client_name ?? '', phone: i.phone ?? '',
      address: i.address ?? '', entry_note: i.entry_note ?? '', scheduled_date: i.scheduled_date ?? '',
      time_from: i.time_from ?? '', time_to: i.time_to ?? '', contact_before: i.contact_before ?? '',
      crew_id: i.crew_id != null ? String(i.crew_id) : '', amount: i.amount != null ? String(i.amount) : '',
      order_total: i.order_total != null ? String(i.order_total) : '', comment: i.comment ?? '',
      kind: i.kind, people: i.crew_members ?? [],
      fault_cause: i.fault_cause ?? '', fault_note: i.fault_note ?? '',
    })
    setEditId(i.id); setFormOpen(true)
  }

  async function save() {
    const orderNos = splitOrderNos(form.order_no)
    if (!orderNos.length) { flash('Укажите номер заказа'); return }
    if (!form.people.length && !form.crew_id) { flash('Кто едет? Отметьте людей'); return }
    const faultErr = faultProblem(form.kind, form.fault_cause, form.fault_note)
    if (faultErr) { flash(faultErr); return }
    const followUp = form.kind === 'rework' || form.kind === 'claim'
    setSaving(true)
    try {
      const row = {
        order_no: orderNos.join('+'),
        order_nos: orderNos,
        kind: form.kind,
        fault_cause: followUp ? form.fault_cause || null : null,
        fault_note: followUp ? form.fault_note.trim() || null : null,
        crew_members: form.people.length ? form.people : null,
        title: form.title.trim() || null,
        client_name: form.client_name.trim() || null,
        phone: form.phone.trim() || null,
        address: form.address.trim() || null,
        entry_note: form.entry_note.trim() || null,
        scheduled_date: form.scheduled_date || null,
        time_from: form.time_from || null,
        time_to: form.time_to || null,
        contact_before: form.contact_before.trim() || null,
        crew_id: form.crew_id ? Number(form.crew_id) : null,
        amount: form.amount !== '' ? Number(form.amount) : null,
        order_total: form.order_total !== '' ? Number(form.order_total) : null,
        comment: form.comment.trim() || null,
      }
      if (editId != null) {
        const { error } = await sb.from('installations').update(row).eq('id', editId)
        if (error) { flash('Ошибка: ' + error.message); return }
      } else {
        const { error } = await sb.from('installations').insert({ ...row, created_by: me || null })
        if (error) { flash('Ошибка: ' + error.message); return }
      }
      setFormOpen(false)
      flash(editId != null ? 'Сохранено' : 'Монтаж создан')
      await load()
    } finally { setSaving(false) }
  }

  async function setStatus(i: Inst, status: Inst['status']) {
    await sb.from('installations').update({
      status,
      closed_at: status === 'done' ? new Date().toISOString() : null,
      closed_by: status === 'done' ? 'office' : null,
    }).eq('id', i.id)
    flash(status === 'done' ? `#${i.order_no} закрыт` : status === 'canceled' ? 'Отменён' : 'Возвращён в работу')
    await load()
  }

  async function copyChat(i: Inst) {
    try {
      await navigator.clipboard.writeText(chatText(i, crewName(i.crew_id)))
      flash('Скопировано — вставьте в чат')
    } catch { flash('Не удалось скопировать') }
  }

  async function addCrew() {
    if (!newCrew.trim()) return
    await sb.from('installation_crews').insert({ name: newCrew.trim() })
    setNewCrew(''); await load()
  }

  const inMonth = (i: Inst) => !i.scheduled_date || i.scheduled_date.slice(0, 7) === month
  const visible = insts.filter(i =>
    inMonth(i) &&
    (filterCrew === 'all' || i.crew_id === filterCrew) &&
    (filterStatus === 'all' ? true : filterStatus === 'done' ? i.status === 'done' : (i.status === 'planned' || i.status === 'unfinished'))
  )
  const byDate = new Map<string, Inst[]>()
  for (const i of visible) {
    const k = i.scheduled_date ?? 'Без даты'
    byDate.set(k, [...(byDate.get(k) ?? []), i])
  }

  // Сводка: неделя (пн–вс) и суммы бригад за текущий месяц по закрытым
  const monday = (() => { const d = new Date(TODAY + 'T00:00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.toISOString().slice(0, 10) })()
  const sunday = (() => { const d = new Date(monday + 'T00:00:00'); d.setDate(d.getDate() + 6); return d.toISOString().slice(0, 10) })()
  const weekInsts = insts.filter(i => i.scheduled_date && i.scheduled_date >= monday && i.scheduled_date <= sunday && i.status !== 'canceled')
  // Сводка месяца — выезды, а не деньги: «сумма монтажа» повторного выезда в календаре
  // бывает нарастающей («26000+5000» после 26000), сложение выездов считало бы её дважды
  const monthInsts = insts.filter(i => i.scheduled_date?.slice(0, 7) === month && i.status !== 'canceled')
  const kindCount = (k: Kind) => monthInsts.filter(i => i.kind === k).length
  const people = new Map<string, number>()
  for (const i of monthInsts) {
    const names = i.crew_members?.length ? i.crew_members : (crewName(i.crew_id) ?? '').split(',').map(x => x.trim()).filter(Boolean)
    for (const n of names) people.set(n, (people.get(n) ?? 0) + 1)
  }

  if (loading) return <SkeletonTable rows={8} />

  const inputCls = 'w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[13px] bg-white outline-none focus:border-[#111110]'
  const lbl = 'text-[11px] font-medium text-[#6b6b66] mb-1 block'

  return (
    <div className="min-h-screen bg-[#f5f5f3] pb-20">
      {toast && <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-xl shadow-lg text-[13px] font-semibold bg-[#111110] text-white">{toast}</div>}

      <div className="bg-white border-b border-[#e4e4e0] px-5 pt-6 pb-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-[20px] font-bold text-[#111110] tracking-tight">🔧 Монтажи</h1>
            <p className="text-[13px] text-[#9a9a95] mt-0.5">
              На этой неделе: {weekInsts.length} · закрыто {weekInsts.filter(i => i.status === 'done').length}
            </p>
            <div className="flex items-center gap-1.5 mt-2">
              <button onClick={() => setMonth(m => shiftMonth(m, -1))} className="w-7 h-7 rounded-lg border border-[#e4e4e0] text-[#6b6b66] hover:border-[#111110]" aria-label="Предыдущий месяц">‹</button>
              <span className="text-[13px] font-semibold text-[#111110] min-w-[120px] text-center">{MONTHS[Number(month.slice(5)) - 1]} {month.slice(0, 4)}</span>
              <button onClick={() => setMonth(m => shiftMonth(m, 1))} className="w-7 h-7 rounded-lg border border-[#e4e4e0] text-[#6b6b66] hover:border-[#111110]" aria-label="Следующий месяц">›</button>
              {month !== TODAY.slice(0, 7) && <button onClick={() => setMonth(TODAY.slice(0, 7))} className="text-[11px] text-[#9a9a95] hover:text-[#111110] ml-1">сегодня</button>}
            </div>
            <p className="text-[12px] text-[#6b6b66] mt-1.5">
              Выездов за месяц {monthInsts.length}: монтажей {kindCount('install')} · рекламаций <span className={kindCount('claim') ? 'text-red-700 font-semibold' : ''}>{kindCount('claim')}</span> · доделок {kindCount('rework')} · этапов {kindCount('stage')}
            </p>
            {sync && (syncStale(sync)
              ? <p className="text-[12px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-2 max-w-[560px]">
                  ⚠️ Перенос из календаря офиса не идёт{sync.lastError ? `: ${sync.lastError}` : '.'}
                  {sync.lastCardDate ? ` Выезды из календаря в приложении — по ${sync.lastCardDate}; назначенное позже сюда не попало.` : ''}
                </p>
              : <p className="text-[12px] text-[#9a9a95] mt-1.5">
                  Из календаря офиса: выезды по {sync.lastCardDate ?? '—'}, перенос прошёл {whenLabel(sync.lastOkAt)}
                </p>)}
          </div>
          <button onClick={openCreate} className="px-4 py-2.5 rounded-xl bg-[#111110] text-white text-[13px] font-semibold hover:opacity-90">
            ＋ Заявка на монтаж
          </button>
        </div>
      </div>

      <div className="px-5 pt-4 max-w-[900px] space-y-4">
        {/* Фильтры */}
        <div className="flex items-center gap-2 flex-wrap">
          {([['all', 'Все'], ['active', 'Назначенные'], ['done', 'Закрытые']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setFilterStatus(k)}
              className={`px-3 py-1.5 rounded-full text-[12px] font-medium border ${filterStatus === k ? 'bg-[#111110] text-white border-[#111110]' : 'bg-white text-[#6b6b66] border-[#e4e4e0]'}`}>
              {l}
            </button>
          ))}
          <select value={filterCrew === 'all' ? 'all' : String(filterCrew)} onChange={e => setFilterCrew(e.target.value === 'all' ? 'all' : Number(e.target.value))}
            className="border border-[#e4e4e0] rounded-lg px-2.5 py-1.5 text-[12px] bg-white ml-auto">
            <option value="all">Все бригады</option>
            {crews.filter(c => c.active).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>

        {/* Форма */}
        {formOpen && (
          <div className="bg-white rounded-xl border border-[#111110] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-bold text-[#111110]">{editId != null ? 'Редактировать монтаж' : 'Новая заявка на монтаж'}</p>
              <button type="button" onClick={recState === 'rec' ? voiceStop : recState === 'idle' ? voiceStart : undefined} disabled={recState === 'busy'}
                className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold ${recState === 'rec' ? 'bg-red-600 text-white animate-pulse' : recState === 'busy' ? 'bg-[#f0f0ec] text-[#9a9a95]' : 'bg-[#111110] text-white'}`}>
                {recState === 'rec' ? '■ Стоп' : recState === 'busy' ? 'Разбираю…' : '🎙 Надиктовать'}
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div><span className={lbl}>№ заказа *</span><input className={inputCls} value={form.order_no} onChange={e => setForm({ ...form, order_no: e.target.value })} placeholder="0715-2 или 0829-2+0823-2" /></div>
              <div><span className={lbl}>Дата</span><input type="date" className={inputCls} value={form.scheduled_date} onChange={e => setForm({ ...form, scheduled_date: e.target.value })} /></div>
              <div><span className={lbl}>Ждут с</span><input type="time" className={inputCls} value={form.time_from} onChange={e => setForm({ ...form, time_from: e.target.value })} /></div>
              <div><span className={lbl}>до</span><input type="time" className={inputCls} value={form.time_to} onChange={e => setForm({ ...form, time_to: e.target.value })} /></div>
            </div>
            <div>
              <span className={lbl}>Кто едет *</span>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {installers.map(m => {
                  const on = form.people.includes(m.name)
                  const busy = form.scheduled_date ? busyThatDay(insts.map(x => ({ ...x, crew_name: crewName(x.crew_id) })), form.scheduled_date, [m.name], editId)[m.name] : 0
                  return (
                    <button key={m.id} type="button" onClick={() => setForm({ ...form, people: on ? form.people.filter(p => p !== m.name) : [...form.people, m.name] })}
                      className={`px-3 py-1.5 rounded-lg text-[12px] border ${on ? 'bg-[#111110] text-white border-[#111110]' : 'border-[#e4e4e0] text-[#111110]'}`}>
                      {m.name}{busy > 0 && <span className={on ? 'text-amber-300' : 'text-amber-700'}> · уже {busy} в этот день</span>}
                    </button>
                  )
                })}
                {!installers.length && <span className="text-[11px] text-[#9a9a95]">Справочник «Монтажники» пуст</span>}
              </div>
            </div>
            <div>
              <span className={lbl}>Вид выезда</span>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {([['install', 'Монтаж'], ['rework', 'Доделка'], ['claim', 'Рекламация'], ['stage', 'Этап']] as const).map(([v, l]) => (
                  <button key={v} type="button" onClick={() => setForm({ ...form, kind: v })}
                    className={`px-3 py-1.5 rounded-lg text-[12px] border ${form.kind === v ? 'bg-[#111110] text-white border-[#111110]' : 'border-[#e4e4e0] text-[#111110]'}`}>{l}</button>
                ))}
              </div>
            </div>
            {(form.kind === 'rework' || form.kind === 'claim') && (
              <div>
                <span className={lbl}>Почему {form.kind === 'claim' ? 'рекламация' : 'доделка'}? *</span>
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {FAULT_CAUSES.map(c => (
                    <button key={c.key} type="button" title={c.hint} onClick={() => setForm({ ...form, fault_cause: c.key })}
                      className={`px-3 py-1.5 rounded-lg text-[12px] border ${form.fault_cause === c.key ? 'bg-[#111110] text-white border-[#111110]' : 'border-[#e4e4e0] text-[#111110]'}`}>{c.label}</button>
                  ))}
                </div>
                <input className={`${inputCls} mt-1.5`} value={form.fault_note} onChange={e => setForm({ ...form, fault_note: e.target.value })}
                  placeholder={form.fault_cause === 'other' ? 'Что случилось — обязательно' : 'Подробнее (необязательно): что именно не так'} />
              </div>
            )}
            <div><span className={lbl}>Изделие / что монтируем</span><input className={inputCls} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="Душевая (заменить дверь)…" /></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div><span className={lbl}>ФИО клиента</span><input className={inputCls} value={form.client_name} onChange={e => setForm({ ...form, client_name: e.target.value })} /></div>
              <div><span className={lbl}>Телефон</span><input className={inputCls} value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="8999…" /></div>
            </div>
            <div><span className={lbl}>Адрес *</span><input className={inputCls} value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} placeholder="Москва г, …" /></div>
            <div><span className={lbl}>Пропуск / как попасть</span><input className={inputCls} value={form.entry_note} onChange={e => setForm({ ...form, entry_note: e.target.value })} placeholder="позвонить за час, заказать пропуск" /></div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <span className={lbl}>Бригада (справочник, если людей не отметили)</span>
                <select className={inputCls} value={form.crew_id} onChange={e => setForm({ ...form, crew_id: e.target.value })}>
                  <option value="">—</option>
                  {crews.filter(c => c.active).map(c => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
                </select>
              </div>
              <div><span className={lbl}>Сумма монтажа, ₽</span><input type="number" className={inputCls} value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} /></div>
              <div><span className={lbl}>Сумма заказа, ₽</span><input type="number" className={inputCls} value={form.order_total} onChange={e => setForm({ ...form, order_total: e.target.value })} /></div>
              <div><span className={lbl}>Связаться с клиентом</span><input className={inputCls} value={form.contact_before} onChange={e => setForm({ ...form, contact_before: e.target.value })} placeholder="за 30 минут" /></div>
            </div>
            <div><span className={lbl}>Комментарий</span><input className={inputCls} value={form.comment} onChange={e => setForm({ ...form, comment: e.target.value })} /></div>
            <div className="flex gap-2">
              <button onClick={save} disabled={saving} className="px-5 py-2.5 rounded-xl bg-[#111110] text-white text-[13px] font-semibold disabled:opacity-50">
                {saving ? 'Сохраняю…' : editId != null ? 'Сохранить' : 'Создать монтаж'}
              </button>
              <button onClick={() => setFormOpen(false)} className="px-4 py-2.5 rounded-xl border border-[#e4e4e0] text-[13px] text-[#6b6b66]">Отмена</button>
            </div>
          </div>
        )}

        {/* Список по дням */}
        {visible.length === 0 && !formOpen && (
          <div className="bg-white rounded-xl border border-[#e4e4e0] p-8 text-center text-[13px] text-[#9a9a95]">
            Монтажей нет — создайте первую заявку
          </div>
        )}
        {[...byDate.entries()].map(([date, list]) => (
          <div key={date}>
            <p className={`text-[11px] font-semibold uppercase tracking-widest mb-2 ${date === TODAY ? 'text-red-700' : 'text-[#9a9a95]'}`}>
              {date === 'Без даты' ? 'Без даты' : dayLabel(date)} · {list.length}
            </p>
            <div className="space-y-2">
              {list.map(i => (
                <div key={i.id} className={`bg-white rounded-xl border p-4 ${i.status === 'done' ? 'border-emerald-200 opacity-80' : i.status === 'canceled' ? 'border-[#e4e4e0] opacity-50' : 'border-[#e4e4e0]'}`}>
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="min-w-0">
                      <p className="text-[14px] font-bold text-[#111110]">
                        {[i.time_from, i.time_to].filter(Boolean).join('–')} · #{i.order_no}
                        {KIND[i.kind] && <span className={`ml-2 text-[9px] font-bold px-1.5 py-0.5 rounded ${KIND[i.kind]!.cls}`}>{KIND[i.kind]!.label}</span>}
                        {(i.kind === 'rework' || i.kind === 'claim') && (i.fault_cause
                          ? <span className="ml-2 text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#f0f0ec] text-[#4b4b47]" title={i.fault_note ?? undefined}>причина: {causeLabel(i.fault_cause).toLowerCase()}</span>
                          : <button onClick={() => openEdit(i)} className="ml-2 text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800" title="Без причины не видно, где теряем — укажите">причина?</button>)}
                        {i.status === 'done' && <span className="ml-2 text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">{i.closed_by === 'installer' ? 'закрыл монтажник' : 'закрыт'}</span>}
                        {i.status === 'unfinished' && <span className="ml-2 text-[9px] font-bold px-1.5 py-0.5 rounded bg-red-100 text-red-700">не закончено</span>}
                        {i.source === 'gcal' && <span className="ml-2 text-[9px] font-medium px-1.5 py-0.5 rounded border border-[#e4e4e0] text-[#9a9a95]" title="Перенесено из Google Календаря офиса. Прошедший выезд закрыт по дате: в календаре отметок о закрытии нет.">из календаря</span>}
                        {i.status === 'canceled' && <span className="ml-2 text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#f0f0ec] text-[#9a9a95]">отменён</span>}
                      </p>
                      {i.title && <p className="text-[13px] text-[#111110] mt-0.5">{i.title}</p>}
                      <p className="text-[12px] text-[#6b6b66] mt-0.5">
                        {[i.client_name, i.phone].filter(Boolean).join(' · ')}
                      </p>
                      {i.address && <p className="text-[12px] text-[#6b6b66]">{i.address}</p>}
                      {i.entry_note && <p className="text-[11px] text-amber-700 mt-0.5">🔑 {i.entry_note}</p>}
                      {i.comment && <p className="text-[11px] text-[#6b6b66] mt-0.5 whitespace-pre-line">💬 {i.comment}</p>}
                      {i.status === 'unfinished' && i.result_note && <p className="text-[12px] text-red-700 mt-0.5">Монтажник: осталось — {i.result_note}</p>}
                    </div>
                    <div className="text-right flex-shrink-0">
                      {(crewName(i.crew_id) ?? i.crew_members?.join(', ')) && <p className="text-[12px] font-semibold text-[#111110]">👷 {crewName(i.crew_id) ?? i.crew_members?.join(', ')}</p>}
                      {i.amount != null && <p className="text-[13px] font-mono text-[#111110] mt-0.5" title="Сумма монтажа из карточки выезда">{RUB(Number(i.amount))} ₽</p>}
                      {i.amount_note && <p className="text-[11px] text-[#9a9a95] max-w-[220px]">{i.amount_note}</p>}
                      {i.contact_before && <p className="text-[11px] text-[#9a9a95] mt-0.5">📞 {i.contact_before}</p>}
                    </div>
                  </div>
                  <div className="flex gap-1.5 mt-3 flex-wrap">
                    <button onClick={() => copyChat(i)} className="px-3 py-1.5 rounded-lg border border-[#e4e4e0] text-[12px] font-medium text-[#111110] hover:border-[#111110]">📋 Скопировать для чата</button>
                    {i.source !== 'gcal' && (
                      <a href={gcalUrl(i, crewName(i.crew_id))} target="_blank" rel="noreferrer"
                        className="px-3 py-1.5 rounded-lg border border-[#e4e4e0] text-[12px] font-medium text-[#111110] hover:border-[#111110]">📅 В Google Календарь</a>
                    )}
                    {(i.status === 'planned' || i.status === 'unfinished') && (
                      <button onClick={() => setStatus(i, 'done')} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[12px] font-medium">✓ Объект закрыт</button>
                    )}
                    {i.status !== 'planned' && i.status !== 'unfinished' && (
                      <button onClick={() => setStatus(i, 'planned')} className="px-3 py-1.5 rounded-lg border border-[#e4e4e0] text-[12px] text-[#6b6b66]">↩ В работу</button>
                    )}
                    <button onClick={() => openEdit(i)} className="px-3 py-1.5 rounded-lg border border-[#e4e4e0] text-[12px] text-[#6b6b66] hover:border-[#111110]">✎</button>
                    {i.status === 'planned' && (
                      <button onClick={() => setStatus(i, 'canceled')} className="px-3 py-1.5 rounded-lg border border-red-200 text-[12px] text-red-600 ml-auto">Отменить</button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}

        {/* Выезды по людям за месяц — счётом, без денег (см. сводку выше) */}
        {people.size > 0 && (
          <div className="bg-white rounded-xl border border-[#e4e4e0] p-4">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-[#9a9a95] mb-2">Выезды за {MONTHS[Number(month.slice(5)) - 1]} · по людям</p>
            {[...people.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => (
              <div key={name} className="flex justify-between text-[13px] py-0.5">
                <span className="text-[#111110]">👷 {name}</span>
                <span className="font-mono font-semibold text-[#111110]">{n}</span>
              </div>
            ))}
          </div>
        )}

        {/* Бригады */}
        <details className="bg-white rounded-xl border border-[#e4e4e0] p-4" open={crewsOpen} onToggle={e => setCrewsOpen((e.target as HTMLDetailsElement).open)}>
          <summary className="text-[11px] font-semibold uppercase tracking-widest text-[#9a9a95] cursor-pointer select-none">Бригады · {crews.filter(c => c.active).length}</summary>
          <div className="mt-2 space-y-1.5">
            {crews.map(c => (
              <div key={c.id} className="flex items-center justify-between text-[13px]">
                <span className={c.active ? 'text-[#111110]' : 'text-[#c4c4be] line-through'}>👷 {c.name}</span>
                <button onClick={async () => { await sb.from('installation_crews').update({ active: !c.active }).eq('id', c.id); load() }}
                  className="text-[11px] text-[#9a9a95] hover:text-[#111110]">{c.active ? 'скрыть' : 'вернуть'}</button>
              </div>
            ))}
            <div className="flex gap-1.5 pt-1">
              <input value={newCrew} onChange={e => setNewCrew(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') addCrew() }}
                placeholder="Женя, Арген" className="flex-1 border border-[#e4e4e0] rounded-lg px-3 py-1.5 text-[13px] bg-white outline-none focus:border-[#111110]" />
              <button onClick={addCrew} className="px-3 py-1.5 rounded-lg bg-[#111110] text-white text-[12px] font-medium">＋ Бригада</button>
            </div>
          </div>
        </details>
      </div>
    </div>
  )
}
