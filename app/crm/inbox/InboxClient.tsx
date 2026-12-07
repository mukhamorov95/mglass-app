'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { workMinutesBetween, timerLevel, waitKind, formatWait, SOFT_LIMIT_MIN, WORK_HOURS, STALE_MISSED_DAYS, type InboxState } from '@/lib/crm/responseTimer'
import { stageZone } from '@/lib/salesZones'

type Channel = { kind: string; value: string; label: string | null }
type Row = {
  contact_id: number
  name: string | null
  last_activity_at: string
  last_reply_at: string | null
  waiting_since: string | null
  state: InboxState
  owner_user_id: string | null
  owner_name: string | null
  last_kind: string | null
  last_channel: string | null
  last_direction: 'in' | 'out' | null
  last_author_kind: string | null
  last_text: string | null
  last_meta: Record<string, unknown> | null
  channels: Channel[]
}
type Item = {
  id: number
  kind: string
  channel: string | null
  direction: 'in' | 'out' | null
  author_kind: string | null
  author_name: string | null
  text: string | null
  attachments: { uri?: string; kind?: string; type?: string }[] | null
  meta: Record<string, unknown> | null
  occurred_at: string
}
type Feed = {
  contact: { id: number; name: string | null; owner_user_id: string | null; owner: { name: string | null } | null }
  channels: Channel[]; items: Item[]; hasMore: boolean; replyEnabled?: boolean
  deals?: AppDeal[]
}
type Staff = { id: string; name: string }
type AppDeal = { id: number; client_name: string | null; title: string | null; stage: string | null; lost_at: string | null; won_at: string | null; archived_at: string | null; system_of_record: string | null; created_at: string }
type AmoDeal = { id: number; name: string; price: number | null; stage: string; pipeline: string; closed: boolean; won: boolean; responsible: string | null; updatedAt: string; url: string }
type Health = {
  silent: { channel: string; lastInAt: string | null; perDay: number; silentWorkDays: number }[]
  stats: { episodes: number; replied: number; within: number; medianMin: number | null; missedCalls: number; missedNoCallback: number
    byManager: { name: string; replied: number; within: number; medianMin: number }[] }
  truncated: boolean
}
type AmoInfo = { id: number; noPhone?: boolean; deals: AmoDeal[]; error?: string }

const CH: Record<string, { code: string; label: string; cls: string }> = {
  whatsapp: { code: 'WA', label: 'WhatsApp', cls: 'bg-[#e4f3e8] text-[#227a43]' },
  telegram: { code: 'TG', label: 'Telegram', cls: 'bg-[#e3f0f8] text-[#1d6a96]' },
  max:      { code: 'MX', label: 'MAX', cls: 'bg-[#ece9f7] text-[#5a46a8]' },
  avito:    { code: 'AV', label: 'Авито', cls: 'bg-[#f1efe9] text-[#6b6656]' },
  phone:    { code: 'ТЛ', label: 'Звонок', cls: 'bg-[#f1f1ee] text-[#5f5f5a]' },
  site:     { code: 'СТ', label: 'Сайт', cls: 'bg-[#f1f1ee] text-[#5f5f5a]' },
  email:    { code: '@', label: 'Почта', cls: 'bg-[#f1f1ee] text-[#5f5f5a]' },
}

function ChBadge({ kind, missed }: { kind: string | null; missed?: boolean }) {
  const c = CH[kind ?? '']
  if (!c) return <span className="inline-block w-5 shrink-0" />
  return (
    <span title={c.label} className={`inline-grid h-4 w-5 shrink-0 place-items-center rounded text-[9px] font-bold ${missed ? 'bg-red-100 text-red-700' : c.cls}`}>
      {c.code}
    </span>
  )
}

const MSK = 'Europe/Moscow'
const fmtTime = (s: string) => new Date(s).toLocaleTimeString('ru-RU', { timeZone: MSK, hour: '2-digit', minute: '2-digit' })
const fmtDay = (s: string) => new Date(s).toLocaleDateString('ru-RU', { timeZone: MSK, day: 'numeric', month: 'long' })
const dayKey = (s: string) => new Date(s).toLocaleDateString('ru-RU', { timeZone: MSK })
function fmtShort(s: string) {
  return dayKey(s) === dayKey(new Date().toISOString()) ? fmtTime(s) : new Date(s).toLocaleDateString('ru-RU', { timeZone: MSK, day: '2-digit', month: '2-digit' })
}
async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: 'no-store' })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(j.error ?? res.statusText)
  return j as T
}
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

const fmtSec = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`
const fmtPhone = (v: string) => `+7 ${v.slice(0, 3)} ${v.slice(3, 6)}-${v.slice(6, 8)}-${v.slice(8)}`

function displayName(name: string | null, channels: Channel[]) {
  if (name) return name
  const ph = channels.find(c => c.kind === 'phone' || c.kind === 'whatsapp')
  if (ph) return fmtPhone(ph.value)
  const tg = channels.find(c => c.label)
  return tg?.label ?? 'Без имени'
}

function callText(direction: string | null, meta: Record<string, unknown> | null) {
  const talk = Number(meta?.talk_sec ?? 0)
  if (direction === 'in') return talk > 0 ? `Входящий звонок · ${fmtSec(talk)}` : 'Пропущенный звонок'
  return talk > 0 ? `Исходящий звонок · ${fmtSec(talk)}` : 'Исходящий, не дозвонились'
}

function preview(r: Row) {
  if (r.last_kind === 'call') return callText(r.last_direction, r.last_meta)
  if (r.last_kind === 'system') return r.last_text ?? 'Отметка'
  const who = r.last_direction === 'out' ? (r.last_author_kind === 'bot' ? 'Бот: ' : 'Вы: ') : ''
  return who + (r.last_text?.replace(/\s+/g, ' ') || 'Вложение')
}

const LEVEL_CLS = {
  ok:   'text-[#9a9a95]',
  warn: 'bg-amber-100 text-amber-800',
  late: 'bg-red-100 text-red-700',
} as const

function WaitBadge({ row, now }: { row: Row; now: number }) {
  if (!row.waiting_since) return null
  const min = workMinutesBetween(new Date(row.waiting_since), new Date(now))
  const lvl = timerLevel(min, waitKind(row))
  return (
    <span title="Рабочие минуты: 9–18 МСК, выходные не считаются" className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${LEVEL_CLS[lvl]}`}>
      {formatWait(min)}
    </span>
  )
}

const CLOSE_REASONS = ['Клиент написал «спасибо»', 'Ответили в другом канале или по телефону', 'Спам или ошибся номером']

// Учёт «ввод в поле» — горячие клавиши списка не должны перехватывать набор текста.
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))

export default function InboxClient() {
  const router = useRouter()
  const params = useSearchParams()
  const selected = Number(params.get('c')) || null

  const [rows, setRows] = useState<Row[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [filter, setFilter] = useState<'missed' | 'waiting' | 'all'>('waiting')
  const [now, setNow] = useState(() => Date.now())
  const [feed, setFeed] = useState<Feed | null>(null)
  const [feedErr, setFeedErr] = useState<{ id: number; text: string } | null>(null)
  const [staff, setStaff] = useState<Staff[]>([])
  const [tick, setTick] = useState(0)
  const [busy, setBusy] = useState(false)
  const [actErr, setActErr] = useState<string | null>(null)
  const [amo, setAmo] = useState<AmoInfo | null>(null)
  const [health, setHealth] = useState<Health | null>(null)
  const [pane, setPane] = useState<'chat' | 'card'>('chat')
  const [closeOpen, setCloseOpen] = useState(false)
  const [cursor, setCursor] = useState<number | null>(null)

  // Сторож каналов и скорость первого ответа — раз в 5 минут, этого достаточно для сводки.
  useEffect(() => {
    const load = () => getJson<Health>('/api/crm/inbox/health').then(setHealth, () => setHealth(null))
    load()
    const t = setInterval(load, 300_000)
    return () => clearInterval(t)
  }, [])
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    getJson<{ staff: Staff[] }>('/api/crm/inbox/staff').then(j => setStaff(j.staff), () => setStaff([]))
  }, [])

  // Состояние меняется только в колбэке ответа: список и лента обновляются раз в 30 секунд.
  const loadList = useCallback(() => {
    getJson<{ rows: Row[] }>('/api/crm/inbox?days=14').then(
      j => { setRows(j.rows); setErr(null); setNow(Date.now()) },
      e => setErr(errText(e)),
    )
  }, [])

  useEffect(() => {
    loadList()
    const t = setInterval(loadList, 30_000)
    return () => clearInterval(t)
  }, [loadList, tick])

  useEffect(() => {
    if (!selected) return
    const load = () => getJson<Feed>(`/api/crm/inbox/${selected}`).then(
      j => { setFeed(j); setFeedErr(null) },
      e => setFeedErr({ id: selected, text: errText(e) }),
    )
    load()
    const t = setInterval(load, 30_000)
    return () => clearInterval(t)
  }, [selected, tick])

  // Сделки клиента в amoCRM — один запрос при открытии клиента (только чтение amo).
  useEffect(() => {
    if (!selected) return
    getJson<{ noPhone: boolean; deals: AmoDeal[] }>(`/api/crm/inbox/${selected}/amo`).then(
      j => setAmo({ id: selected, noPhone: j.noPhone, deals: j.deals }),
      e => setAmo({ id: selected, deals: [], error: errText(e) }),
    )
  }, [selected])

  // «Взять», «Закрепить», «Закрыть без ответа» — пишут только в нашу базу, в amoCRM ничего не уходит.
  const act = (body: Record<string, unknown>) => {
    if (!selected || busy) return
    setBusy(true)
    setActErr(null)
    fetch(`/api/crm/inbox/${selected}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(async res => { if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText) })
      .then(() => setTick(t => t + 1), e => setActErr(errText(e)))
      .finally(() => setBusy(false))
  }

  const feedLoading = !!selected && feed?.contact.id !== selected && feedErr?.id !== selected

  const lastItemId = feed?.items[feed.items.length - 1]?.id
  useEffect(() => { bottomRef.current?.scrollIntoView({ block: 'end' }) }, [lastItemId, selected, pane])

  const missedCount = useMemo(() => (rows ?? []).filter(r => r.state === 'missed').length, [rows])
  const waitingCount = useMemo(() => (rows ?? []).filter(r => r.waiting_since).length, [rows])
  const shown = useMemo(() => (rows ?? []).filter(r =>
    filter === 'all' || (filter === 'missed' ? r.state === 'missed' : !!r.waiting_since)), [rows, filter])

  const open = useCallback((id: number | null) => {
    setPane('chat'); setCloseOpen(false)
    if (id) setCursor(id)
    router.replace(id ? `/crm/inbox?c=${id}` : '/crm/inbox', { scroll: false })
  }, [router])
  const current = rows?.find(r => r.contact_id === selected) ?? null

  // J/K — соседний клиент (в списке двигают курсор, в карточке сразу открывают), Enter — открыть, Esc — к списку.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return
      const k = e.key.toLowerCase()
      if (k === 'escape') { if (closeOpen) setCloseOpen(false); else if (selected) open(null); return }
      const ids = shown.map(r => r.contact_id)
      if (!ids.length) return
      const at = ids.indexOf(selected ?? cursor ?? -1)
      const step = k === 'j' || k === 'о' || e.key === 'ArrowDown' ? 1 : k === 'k' || k === 'л' || e.key === 'ArrowUp' ? -1 : 0
      if (step) {
        e.preventDefault()
        const next = ids[Math.min(ids.length - 1, Math.max(0, at < 0 ? 0 : at + step))]
        if (selected) open(next); else setCursor(next)
      } else if (k === 'enter' && !selected && cursor) {
        open(cursor)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [shown, selected, cursor, closeOpen, open])

  const openDeal = amo?.id === selected ? amo.deals.find(d => !d.closed) ?? amo.deals[0] ?? null : null
  const zone = openDeal && /продаж/i.test(openDeal.pipeline) ? stageZone(openDeal.stage) : null
  const phones = feed?.contact.id === selected ? feed.channels.filter(c => c.kind === 'phone') : []
  const name = feed?.contact.id === selected ? displayName(feed.contact.name, feed.channels) : current ? displayName(current.name, current.channels) : '…'

  // ---------- Список клиентов: отдельный экран, как список сделок ----------
  if (!selected) {
    return (
      <div className="flex h-[calc(100dvh-3rem)] justify-center bg-[#f5f5f3] text-[#111110] lg:h-dvh">
        <div className="flex w-full max-w-[880px] flex-col border-x border-[#e4e4e0] bg-white">
          <div className="border-b border-[#e4e4e0] px-4 pb-2 pt-4">
            <div className="flex items-baseline justify-between">
              <h1 className="text-lg font-semibold">Входящие</h1>
              <span className="text-[11px] text-[#9a9a95]">пилот</span>
            </div>
            {health && <HealthStrip h={health} />}
            <div className="mt-3 flex flex-wrap gap-1 text-sm">
              {([['missed', 'Перезвонить', missedCount], ['waiting', 'Ждут ответа', waitingCount], ['all', 'Все', rows?.length ?? 0]] as const).map(([k, label, n]) => (
                <button key={k} onClick={() => setFilter(k)}
                  className={`rounded-full border px-3 py-1 ${filter === k ? 'border-[#111110] bg-[#111110] text-white' : 'border-[#e4e4e0] text-[#5f5f5a] hover:border-[#cfcfca]'}`}>
                  {label}{rows ? <span className={`ml-1.5 tabular-nums ${filter !== k && k === 'missed' && n ? 'text-red-700' : ''}`}>{n}</span> : null}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto">
            {err && <p className="m-4 rounded-md bg-red-50 p-3 text-sm text-red-700">Не загрузилось: {err}</p>}
            {!rows && !err && <p className="p-4 text-sm text-[#9a9a95]">Загружаю…</p>}
            {rows && shown.length === 0 && (
              <p className="p-6 text-center text-sm text-[#9a9a95]">{filter === 'missed' ? 'Все пропущенные перезвонены.' : filter === 'waiting' ? 'Никто не ждёт ответа.' : 'За 14 дней обращений нет.'}</p>
            )}
            {shown.map(r => {
              const isNew = r.waiting_since && waitKind(r) === 'new'
              return (
                <button
                  key={r.contact_id}
                  onClick={() => open(r.contact_id)}
                  className={`grid w-full grid-cols-[20px_1fr_auto] items-center gap-x-2 gap-y-0.5 border-b border-[#f0f0ed] px-4 py-2.5 text-left hover:bg-[#fafaf8] ${r.contact_id === cursor ? 'bg-[#efefec] shadow-[inset_2px_0_0_#111110]' : ''}`}
                >
                  <ChBadge kind={r.last_channel} missed={r.state === 'missed'} />
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-sm font-semibold">{displayName(r.name, r.channels)}</span>
                    {isNew && <span className="shrink-0 rounded bg-[#111110] px-1.5 text-[11px] text-white">новый</span>}
                    {!r.owner_name && <span className="shrink-0 rounded bg-amber-50 px-1.5 text-[11px] text-amber-800">без отв.</span>}
                    {r.owner_name && <span className="shrink-0 truncate text-[11px] text-[#9a9a95]">{r.owner_name}</span>}
                  </span>
                  {r.waiting_since
                    ? <WaitBadge row={r} now={now} />
                    : <span className="shrink-0 text-[11px] text-[#9a9a95]">{fmtShort(r.last_activity_at)}</span>}
                  <span className="col-start-2 col-end-4 truncate text-[13px] text-[#5f5f5a]">{preview(r)}</span>
                </button>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#e4e4e0] px-4 py-2 text-[11px] text-[#9a9a95]">
            <span className="hidden gap-1 md:inline-flex"><Kbd>J</Kbd><Kbd>K</Kbd> вниз/вверх · <Kbd>Enter</Kbd> открыть · <Kbd>Esc</Kbd> к списку</span>
            <span>Таймер — рабочие минуты ({WORK_HOURS.start}–{WORK_HOURS.end} МСК, без выходных). Красный: новый клиент ждёт {SOFT_LIMIT_MIN}+ мин или пропущенный звонок; повторному — янтарный с {SOFT_LIMIT_MIN} мин. Без перезвона дольше {STALE_MISSED_DAYS} дней пропущенный уходит из списка.</span>
          </div>
        </div>
      </div>
    )
  }

  // ---------- Карточка клиента: данные слева, переписка справа ----------
  return (
    <div className="flex h-[calc(100dvh-3rem)] bg-[#f5f5f3] text-[#111110] lg:h-dvh">
      <aside className={`${pane === 'card' ? 'flex' : 'hidden'} w-full flex-col overflow-y-auto border-r border-[#e4e4e0] bg-white md:flex md:w-[380px] md:shrink-0`}>
        <div className="bg-[#111110] px-4 pb-3 pt-3 text-[#f3f3f0]">
          <button onClick={() => open(null)} className="flex w-full items-center gap-1.5 text-[12px] text-[#bdbdb8] hover:text-white">
            ← Входящие
            <span className="ml-auto hidden items-center gap-1 md:inline-flex"><Kbd dark>K</Kbd><Kbd dark>J</Kbd> соседний клиент</span>
          </button>
          <div className="mt-2 flex items-start gap-2">
            <h1 className="min-w-0 flex-1 truncate text-lg font-semibold">{name}</h1>
            {current && <WaitBadge row={current} now={now} />}
          </div>
          {phones.length > 0 && <div className="text-[13px] tabular-nums text-[#bdbdb8]">{phones.map(p => fmtPhone(p.value)).join(', ')}</div>}
          <div className="mt-2.5 text-[12px] text-[#bdbdb8]">
            {amo?.id !== selected ? 'Сделка в amoCRM: ищу…'
              : openDeal ? <>{zone ? `${ZONE_NAMES[zone]} · ` : `${openDeal.pipeline} · `}<b className="font-semibold text-white">{openDeal.stage}</b></>
              : 'Сделки в amoCRM нет'}
          </div>
          <div className="mt-1.5 flex gap-0.5">
            {[1, 2, 3].map(n => <i key={n} className={`h-[3px] flex-1 rounded ${zone && n <= zone ? 'bg-[#f3f3f0]' : 'bg-[#3a3a37]'}`} />)}
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {phones[0] && (
              <a href={`tel:+7${phones[0].value}`} className={`rounded-md border px-2.5 py-1 text-[12px] ${current?.state === 'missed' ? 'border-[#f3f3f0] bg-[#f3f3f0] text-[#111110]' : 'border-[#3a3a37] bg-[#2a2a28]'}`}>
                Позвонить
              </a>
            )}
            {feed?.contact.id === selected && (() => {
              // 10.3: заявка → сделка одной кнопкой; есть открытая сделка приложения — ведём в неё, а не плодим дубль.
              const openApp = (feed.deals ?? []).find(d => d.system_of_record === 'app' && !d.lost_at && !d.won_at && !d.archived_at)
              return openApp
                ? <button onClick={() => router.push(`/deal/${openApp.id}`)} className="rounded-md border border-[#f3f3f0] bg-[#f3f3f0] px-2.5 py-1 text-[12px] font-semibold text-[#111110]">Открыть сделку</button>
                : <button onClick={() => router.push(`/crm/pipeline?new=${selected}`)} className="rounded-md border border-[#f3f3f0] bg-[#f3f3f0] px-2.5 py-1 text-[12px] font-semibold text-[#111110]">В сделку</button>
            })()}
            {feed?.contact.id === selected && !feed.contact.owner_user_id && (
              <button disabled={busy} onClick={() => act({ action: 'take' })} className="rounded-md border border-[#3a3a37] bg-[#2a2a28] px-2.5 py-1 text-[12px] disabled:opacity-50">
                Взять себе
              </button>
            )}
            <button onClick={() => setPane('chat')} className="ml-auto rounded-md border border-[#3a3a37] px-2.5 py-1 text-[12px] md:hidden">Переписка →</button>
          </div>
        </div>

        {feed?.contact.id === selected && (
          <section className="border-b border-[#e4e4e0] px-4 py-3 text-[13px]">
            <dl className="grid grid-cols-[104px_1fr] items-center gap-x-2 gap-y-2">
              <dt className="text-[#9a9a95]">Ответственный</dt>
              <dd>
                <select
                  value={feed.contact.owner_user_id ?? ''}
                  disabled={busy}
                  onChange={e => act({ action: 'assign', userId: e.target.value || null })}
                  className={`w-full rounded-md border border-[#e4e4e0] bg-white px-2 py-1 ${feed.contact.owner_user_id ? '' : 'text-amber-800'}`}
                >
                  <option value="">не назначен</option>
                  {staff.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                  {feed.contact.owner_user_id && !staff.some(u => u.id === feed.contact.owner_user_id) && (
                    <option value={feed.contact.owner_user_id}>{feed.contact.owner?.name ?? 'другой сотрудник'}</option>
                  )}
                </select>
              </dd>
              <dt className="text-[#9a9a95]">Каналы</dt>
              <dd className="flex flex-wrap gap-x-3 gap-y-1">
                {feed.channels.map(c => (
                  <span key={`${c.kind}:${c.value}`} className="inline-flex items-center gap-1">
                    <ChBadge kind={c.kind} />
                    <span className="text-[12px] text-[#5f5f5a]">{c.label ?? (c.kind === 'phone' || c.kind === 'whatsapp' ? fmtPhone(c.value) : CH[c.kind]?.label ?? c.kind)}</span>
                  </span>
                ))}
              </dd>
            </dl>
            {actErr && <p className="mt-2 text-red-700">Не сохранилось: {actErr}</p>}
          </section>
        )}

        {feed?.contact.id === selected && (feed.deals ?? []).some(d => d.system_of_record === 'app') && (
          <section className="border-b border-[#e4e4e0] px-4 py-3 text-[13px]">
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#9a9a95]">Сделки в приложении</p>
            {(feed.deals ?? []).filter(d => d.system_of_record === 'app').map(d => (
              <a key={d.id} href={`/deal/${d.id}`} className="flex items-center justify-between gap-2 py-1 hover:underline">
                <span className="truncate">{d.title || d.client_name || `Сделка #${d.id}`}</span>
                <span className="shrink-0 text-[12px] text-[#9a9a95]">{d.lost_at ? 'отказ' : d.won_at ? 'успешно' : d.stage ?? 'открыта'}</span>
              </a>
            ))}
          </section>
        )}
        <AmoDeals info={amo?.id === selected ? amo : null} />
        <SummaryPanel key={selected} id={selected} />
      </aside>

      <section className={`${pane === 'chat' ? 'flex' : 'hidden'} min-w-0 flex-1 flex-col md:flex`}>
        <header className="flex items-center gap-2 border-b border-[#e4e4e0] bg-white px-4 py-2.5">
          <button onClick={() => open(null)} className="text-sm text-[#5f5f5a] md:hidden">←</button>
          <ChBadge kind={current?.last_channel ?? null} missed={current?.state === 'missed'} />
          <div className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</div>
          <button onClick={() => setPane('card')} className="rounded-md border border-[#e4e4e0] px-2.5 py-1 text-[12px] md:hidden">Клиент</button>
          {current?.waiting_since && (
            <div className="relative">
              <button disabled={busy} onClick={() => setCloseOpen(o => !o)} className="rounded-md border border-[#e4e4e0] px-2.5 py-1 text-[12px] text-[#5f5f5a] hover:bg-[#f5f5f3] disabled:opacity-50">
                Закрыть без ответа
              </button>
              {closeOpen && <CloseMenu onPick={note => { setCloseOpen(false); act({ action: 'close', note }) }} />}
            </div>
          )}
        </header>

        <div className="flex-1 overflow-y-auto px-3 py-4 md:px-6">
          {feedErr?.id === selected && <p className="rounded-md bg-red-50 p-3 text-sm text-red-700">Не загрузилось: {feedErr.text}</p>}
          {feedLoading && <p className="text-sm text-[#9a9a95]">Загружаю…</p>}
          {feed?.contact.id === selected && (
            <>
              {feed.hasMore && <p className="mb-3 text-center text-[11px] text-[#9a9a95]">Показаны последние 300 событий</p>}
              {feed.items.map((it, i) => {
                const prev = feed.items[i - 1]
                const newDay = !prev || dayKey(prev.occurred_at) !== dayKey(it.occurred_at)
                return (
                  <div key={it.id}>
                    {newDay && <div className="my-3 text-center text-[11px] text-[#9a9a95]">{fmtDay(it.occurred_at)}</div>}
                    <FeedItem it={it} />
                  </div>
                )
              })}
              <div ref={bottomRef} />
            </>
          )}
        </div>

        <Composer key={selected} id={selected} enabled={feed?.contact.id === selected && !!feed.replyEnabled} onSent={() => setTick(t => t + 1)} />
      </section>
    </div>
  )
}

const ZONE_NAMES: Record<number, string> = { 1: 'Квалификация', 2: 'Продажа', 3: 'Производство' }

function Kbd({ children, dark }: { children: React.ReactNode; dark?: boolean }) {
  return <kbd className={`rounded border border-b-2 px-1 font-sans text-[10px] ${dark ? 'border-[#3a3a37] bg-[#2a2a28] text-[#bdbdb8]' : 'border-[#e4e4e0] bg-white text-[#5f5f5a]'}`}>{children}</kbd>
}

// Причина закрытия без ответа — выбором, а не окном браузера; своя — строкой и Enter.
function CloseMenu({ onPick }: { onPick: (note: string) => void }) {
  const [other, setOther] = useState('')
  return (
    <div className="absolute right-0 top-9 z-30 w-72 rounded-lg border border-[#e4e4e0] bg-white p-1.5 text-[13px] shadow-lg">
      <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-[#9a9a95]">Почему закрыть без ответа?</div>
      {CLOSE_REASONS.map(r => (
        <button key={r} onClick={() => onPick(r)} className="block w-full rounded px-2 py-1.5 text-left hover:bg-[#f5f5f3]">{r}</button>
      ))}
      <input
        autoFocus={false}
        value={other}
        onChange={e => setOther(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && other.trim()) onPick(other.trim()) }}
        placeholder="Своя причина и Enter"
        className="mt-1 w-full rounded border border-[#e4e4e0] px-2 py-1 outline-none focus:border-[#9a9a95]"
      />
    </div>
  )
}

function Attachments({ list }: { list: Item['attachments'] }) {
  if (!list?.length) return null
  return (
    <div className="mt-1 space-y-1">
      {list.map((a, i) => {
        if (!a.uri) return null
        const kind = a.kind ?? a.type ?? ''
        if (kind === 'image') {
          // eslint-disable-next-line @next/next/no-img-element
          return <a key={i} href={a.uri} target="_blank" rel="noreferrer"><img src={a.uri} alt="" className="max-h-60 rounded-md" /></a>
        }
        if (kind === 'audio') return <audio key={i} controls preload="none" src={a.uri} className="h-9 w-60" />
        return <a key={i} href={a.uri} target="_blank" rel="noreferrer" className="block text-[13px] underline">{kind === 'video' ? 'Видео' : 'Файл'} ↗</a>
      })}
    </div>
  )
}

function FeedItem({ it }: { it: Item }) {
  if (it.kind === 'system') {
    return (
      <div className="my-2 flex justify-center">
        <span className="rounded-full bg-[#f0f0ed] px-3 py-1 text-[12px] text-[#5f5f5a]">
          {it.text}{it.author_name ? ` · ${it.author_name}` : ''} · {fmtTime(it.occurred_at)}
        </span>
      </div>
    )
  }
  if (it.kind === 'call') {
    const missed = it.direction === 'in' && Number(it.meta?.talk_sec ?? 0) === 0
    return (
      <div className="my-2 flex justify-center">
        <span className={`rounded-full px-3 py-1 text-[12px] ${missed ? 'bg-red-50 text-red-700' : 'bg-[#ecece8] text-[#5f5f5a]'}`}>
          {callText(it.direction, it.meta)} · {fmtTime(it.occurred_at)}
        </span>
      </div>
    )
  }
  const out = it.direction === 'out'
  const ch = CH[it.channel ?? '']
  const who = out ? (it.author_kind === 'bot' ? 'Бот' : it.author_name ?? 'Менеджер') : null
  return (
    <div className={`my-1.5 flex ${out ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-[14px] leading-snug shadow-[0_1px_0_rgba(0,0,0,0.04)] ${out ? (it.author_kind === 'bot' ? 'bg-[#eef0fb]' : 'bg-[#e8f3e8]') : 'bg-white'}`}>
        {who && <div className="mb-0.5 text-[11px] font-medium text-[#5f5f5a]">{who}</div>}
        {it.text && <div className="whitespace-pre-wrap break-words">{it.text}</div>}
        {/* Тексты исходящих Wazzup пишутся в базу с 13.10 (С1); у более ранних есть только факт ответа. */}
        {!it.text && !it.attachments?.length && <div className="text-[13px] italic text-[#9a9a95]">{out ? 'Текст не сохранён — ответ до 13.10' : 'Без текста'}</div>}
        <Attachments list={it.attachments} />
        <div className="mt-0.5 text-right text-[10px] text-[#9a9a95]">{ch ? `${ch.label} · ` : ''}{fmtTime(it.occurred_at)}</div>
      </div>
    </div>
  )
}

const RUB = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`

// Сделки клиента в amoCRM: пока менеджеры работают там, это правда о сделке.
function AmoDeals({ info }: { info: AmoInfo | null }) {
  if (!info) return <div className="border-b border-[#e4e4e0] bg-[#fafaf8] px-4 py-2 text-[12px] text-[#9a9a95]">Сделки в amoCRM: ищу по телефону…</div>
  if (info.error) return <div className="border-b border-[#e4e4e0] bg-[#fafaf8] px-4 py-2 text-[12px] text-red-700">Сделки в amoCRM не загрузились: {info.error}</div>
  if (info.noPhone) return <div className="border-b border-[#e4e4e0] bg-[#fafaf8] px-4 py-2 text-[12px] text-[#9a9a95]">Сделки в amoCRM: у клиента нет телефона, искать не по чему</div>
  if (info.deals.length === 0) return <div className="border-b border-[#e4e4e0] bg-[#fafaf8] px-4 py-2 text-[12px] text-amber-700">В amoCRM по этому номеру сделок нет</div>
  return (
    <div className="space-y-1 border-b border-[#e4e4e0] bg-[#fafaf8] px-4 py-2 text-[13px]">
      {info.deals.slice(0, 3).map(d => (
        <a key={d.id} href={d.url} target="_blank" rel="noreferrer" className="flex flex-wrap items-baseline gap-x-2 hover:underline">
          <span className={`rounded px-1.5 text-[11px] ${d.closed ? (d.won ? 'bg-green-100 text-green-800' : 'bg-[#ecece8] text-[#5f5f5a]') : 'bg-blue-50 text-blue-800'}`}>{d.stage}</span>
          <span className="min-w-0 truncate">{d.name}</span>
          {d.price ? <span className="text-[#5f5f5a]">{RUB(d.price)}</span> : null}
          <span className="text-[11px] text-[#9a9a95]">{d.responsible ?? 'без ответственного'} · amoCRM ↗</span>
        </a>
      ))}
      {info.deals.length > 3 && <div className="text-[11px] text-[#9a9a95]">и ещё {info.deals.length - 3} в amoCRM</div>}
    </div>
  )
}

// Ответ клиенту в его последний мессенджер через Wazzup. Пока владелец не включил отправку
// (CRM_REPLY_ENABLED), поле видно, но кнопки нет — отвечать в amoCRM, как раньше.
function Composer({ id, enabled, onSent }: { id: number; enabled: boolean; onSent: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  if (!enabled) {
    return (
      <footer className="border-t border-[#e4e4e0] bg-white px-4 py-2.5 text-[12px] text-[#9a9a95]">
        Отправка из приложения выключена — отвечайте как обычно, в amoCRM.
      </footer>
    )
  }
  const send = () => {
    const t = text.trim()
    if (!t || busy) return
    setBusy(true); setErr(null)
    fetch(`/api/crm/inbox/${id}/reply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: t }) })
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error ?? r.statusText)
        setText(''); onSent()
      })
      .catch(e => setErr(errText(e)))
      .finally(() => setBusy(false))
  }
  return (
    <footer className="border-t border-[#e4e4e0] bg-white px-3 py-2">
      {err && <p className="mb-1 text-[12px] text-red-700">Не отправлено: {err}</p>}
      <div className="flex items-end gap-2">
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send() }}
          rows={2}
          maxLength={4000}
          placeholder="Ответ клиенту — уйдёт в его последний мессенджер (⌘+Enter)"
          className="min-h-[44px] flex-1 resize-y rounded-md border border-[#e4e4e0] px-2.5 py-1.5 text-[14px] outline-none focus:border-[#9a9a95]"
        />
        <button onClick={send} disabled={busy || !text.trim()} className="rounded-md bg-[#111110] px-3 py-2 text-[13px] text-white disabled:opacity-40">
          {busy ? 'Отправляю…' : 'Отправить'}
        </button>
      </div>
    </footer>
  )
}

type SummaryState = {
  summary: { who: string; wants: string; stage: string; nextStep: string; risks: string[] } | null
  createdAt: string | null
  eventsUsed: number | null
  stale: boolean
  calculations: { id: number; created_at: string; product_type: string | null; final_price: number | null; status: string | null; order_number: string | null }[]
}

// ИИ-сводка по клиенту: пишется только по нажатию (платный вызов модели) и хранится.
// Денег в тексте нет — суммы берутся из расчётов клиента, строкой ниже.
function SummaryPanel({ id }: { id: number }) {
  const [st, setSt] = useState<SummaryState | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(true)

  useEffect(() => {
    getJson<SummaryState>(`/api/crm/inbox/${id}/summary`).then(setSt, e => setErr(errText(e)))
  }, [id])

  const write = () => {
    setBusy(true); setErr(null)
    fetch(`/api/crm/inbox/${id}/summary`, { method: 'POST' })
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? r.statusText); setSt(j as SummaryState) })
      .catch(e => setErr(errText(e)))
      .finally(() => setBusy(false))
  }

  const s = st?.summary
  const calcs = st?.calculations ?? []
  return (
    <div className="border-b border-[#e4e4e0] px-4 py-2 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => setOpen(o => !o)} className="text-[12px] font-medium text-[#5f5f5a]">Сводка {open ? '▴' : '▾'}</button>
        {st?.createdAt && <span className="text-[11px] text-[#9a9a95]">написана {fmtShort(st.createdAt)} по {st.eventsUsed} событиям{st.stale ? ' · есть новые сообщения' : ''}</span>}
        <button onClick={write} disabled={busy || !st} className="ml-auto rounded-md border border-[#e4e4e0] px-2.5 py-0.5 text-[12px] text-[#5f5f5a] hover:bg-[#f5f5f3] disabled:opacity-50">
          {busy ? 'Пишу…' : s ? (st?.stale ? 'Обновить' : 'Написать заново') : 'Написать сводку'}
        </button>
      </div>
      {err && <p className="mt-1 text-[12px] text-red-700">{err}</p>}
      {open && s && (
        <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[13px]">
          <dt className="text-[#9a9a95]">Кто</dt><dd>{s.who || 'не сказано'}</dd>
          <dt className="text-[#9a9a95]">Хочет</dt><dd>{s.wants || 'не сказано'}</dd>
          <dt className="text-[#9a9a95]">Где сейчас</dt><dd>{s.stage || 'не сказано'}</dd>
          <dt className="text-[#9a9a95]">Дальше</dt><dd className="font-medium">{s.nextStep || '—'}</dd>
          {s.risks.length > 0 && <><dt className="text-[#9a9a95]">Риски</dt><dd className="text-amber-800">{s.risks.join(' · ')}</dd></>}
        </dl>
      )}
      {open && st && (
        <div className="mt-1 text-[12px] text-[#5f5f5a]">
          {calcs.length === 0
            ? <span className="text-[#9a9a95]">Расчётов по телефону клиента нет</span>
            : <>Расчёты: {calcs.slice(0, 3).map(c => (
                <a key={c.id} href={`/calculations/${c.id}`} className="mr-2 hover:underline">
                  {c.order_number ?? `№${c.id}`} · {c.product_type ?? 'изделие'}{c.final_price ? ` · ${RUB(c.final_price)}` : ''}
                </a>
              ))}{calcs.length > 3 && <span className="text-[#9a9a95]">и ещё {calcs.length - 3}</span>}</>}
        </div>
      )}
    </div>
  )
}

const CH_NAME: Record<string, string> = { whatsapp: 'WhatsApp', telegram: 'Telegram', max: 'MAX', avito: 'Авито', phone: 'Звонки', site: 'Сайт', email: 'Почта' }

// Над списком: замолчавший живой канал (поломка приёма, а не отсутствие клиентов) и скорость
// первого ответа за 7 дней. Цифры — с знаменателем: «за 15 мин — 250 из 406».
function HealthStrip({ h }: { h: Health }) {
  const [open, setOpen] = useState(false)
  const s = h.stats
  return (
    <div className="mt-2 space-y-1.5 text-[12px]">
      {h.silent.map(c => (
        <div key={c.channel} className="rounded-md bg-red-50 px-2 py-1.5 text-red-800">
          {CH_NAME[c.channel] ?? c.channel} молчит {c.silentWorkDays} раб. дн
          {c.lastInAt ? ` (последнее — ${new Date(c.lastInAt).toLocaleDateString('ru-RU', { timeZone: MSK, day: 'numeric', month: 'long' })})` : ''}
          , обычно ~{c.perDay} в день. Похоже, сообщения не доходят — проверьте подключение канала.
        </div>
      ))}
      <button onClick={() => setOpen(o => !o)} className="block w-full rounded-md bg-[#f5f5f3] px-2 py-1.5 text-left text-[#5f5f5a] hover:bg-[#efefec]">
        Первый ответ за 7 дней: медиана <b className="text-[#111110]">{s.medianMin == null ? '—' : formatWait(s.medianMin)}</b>
        {' · '}за {SOFT_LIMIT_MIN} мин — {s.within} из {s.replied}
        {' · '}без ответа — {s.episodes - s.replied}
        {s.missedCalls ? <> · пропущенных без перезвона — <span className={s.missedNoCallback ? 'text-red-700' : ''}>{s.missedNoCallback} из {s.missedCalls}</span></> : null}
        {h.truncated ? ' · данные неполные' : ''}
        <span className="float-right">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <table className="w-full text-[12px]">
          <thead className="text-[#9a9a95]"><tr><th className="text-left font-normal">Кто ответил</th><th className="text-right font-normal">ответов</th><th className="text-right font-normal">за {SOFT_LIMIT_MIN} мин</th><th className="text-right font-normal">медиана</th></tr></thead>
          <tbody>
            {s.byManager.map(m => (
              <tr key={m.name} className="border-t border-[#f0f0ed]">
                <td>{m.name}</td><td className="text-right tabular-nums">{m.replied}</td>
                <td className="text-right tabular-nums">{m.within} из {m.replied}</td>
                <td className="text-right tabular-nums">{formatWait(m.medianMin)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
