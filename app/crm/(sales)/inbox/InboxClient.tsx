'use client'

import Dictation from '@/app/crm/Dictation'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { BALL_DAYS, isBallText } from '@/lib/crm/clientSignals'
import { waitLabel } from '@/lib/crm/waitLabel'
import { workMinutesBetween, timerLevel, waitKind, SOFT_LIMIT_MIN, WORK_HOURS, STALE_MISSED_DAYS, type InboxState } from '@/lib/crm/responseTimer'
import { stageZone } from '@/lib/salesZones'
import CallButton from '@/app/crm/CallButton'
import { cleanName, hasPassport, nowLine, paidInChat } from '@/lib/crm/clientCard'
import { DealDocsMini } from '@/app/deal/[id]/DealDocuments'
import { dueState, fmtDue, nextTask, quickDue, type DealTask } from '@/lib/crm/dealTasks'
import { Bar, LoadFail, SkeletonRows } from '@/app/crm/CrmUi'
import { fillTemplate, type ReplyTemplate } from '@/lib/crm/templates'
import { loadJson } from '@/lib/toast'
import { chatOptions, defaultChat, mailtoHref, type ChatKind } from '@/lib/crm/composer'
import { MAX_NOTE_FILES, type NoteFile } from '@/lib/crm/noteFiles'
import { PHOTO_JPEG_QUALITY, photoScale } from '@/lib/partner/drawingFiles'

type Channel = { kind: string; value: string; label: string | null }
type Row = {
  contact_id: number
  name: string | null
  last_activity_at: string
  last_reply_at: string | null
  waiting_since: string | null
  state: InboxState
  has_history?: boolean
  last_in_at?: string | null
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
  attachments: { uri?: string; kind?: string; type?: string; name?: string }[] | null
  meta: Record<string, unknown> | null
  occurred_at: string
}
type Feed = {
  contact: { id: number; name: string | null; owner_user_id: string | null; owner: { name: string | null } | null; created_at?: string }
  channels: Channel[]; items: Item[]; hasMore: boolean; replyEnabled?: boolean
  deals?: AppDeal[]
}
type Staff = { id: string; name: string }
type Reminder = { id: number; title: string; due_at: string; done_at: string | null }
type AppDeal = { id: number; client_name: string | null; title: string | null; stage: string | null; lost_at: string | null; won_at: string | null; archived_at: string | null; system_of_record: string | null; created_at: string }
type AmoDeal = { id: number; name: string; price: number | null; stage: string; pipeline: string; closed: boolean; won: boolean; responsible: string | null; updatedAt: string; url: string }
type Health = {
  silent: { channel: string; lastInAt: string | null; perDay: number; silentWorkDays: number }[]
  stats: { episodes: number; replied: number; within: number; medianMin: number | null; missedCalls: number; missedNoCallback: number
    byManager: { name: string; replied: number; within: number; medianMin: number }[] }
  truncated: boolean
}
type AmoInfo = { id: number; noPhone?: boolean; amoContactName?: string | null; amoEmail?: string | null; deals: AmoDeal[]; error?: string }

const CH: Record<string, { code: string; label: string; cls: string }> = {
  whatsapp: { code: 'WA', label: 'WhatsApp', cls: 'bg-[#e4f3e8] text-[#227a43]' },
  telegram: { code: 'TG', label: 'Telegram', cls: 'bg-[#e3f0f8] text-[#1d6a96]' },
  max:      { code: 'MX', label: 'MAX', cls: 'bg-[#ece9f7] text-[#5a46a8]' },
  avito:    { code: 'AV', label: 'Авито', cls: 'bg-[#f1efe9] text-[#6b6656]' },
  phone:    { code: 'ТЛ', label: 'Звонок', cls: 'bg-[var(--mg-fill2)] text-[var(--mg-label2)]' },
  site:     { code: 'СТ', label: 'Сайт', cls: 'bg-[var(--mg-fill2)] text-[var(--mg-label2)]' },
  email:    { code: '@', label: 'Почта', cls: 'bg-[var(--mg-fill2)] text-[var(--mg-label2)]' },
}

const PHONE_PATH = 'M3 2h3l1.5 3.5-2 1.3a8 8 0 004 4l1.2-2L14 10.3V13a1 1 0 01-1 1A11 11 0 012 3a1 1 0 011-1z'

function ChBadge({ kind, missed }: { kind: string | null; missed?: boolean }) {
  if (missed || kind === 'phone') {
    return (
      <span title="Звонок" className={`inline-grid h-4 w-5 shrink-0 place-items-center rounded ${missed ? 'bg-[var(--mg-redBg)] text-[var(--mg-red)]' : 'bg-[var(--mg-fill2)] text-[var(--mg-label2)]'}`}>
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d={PHONE_PATH} />{missed && <path d="M10 2l4 4M14 2l-4 4" />}</svg>
      </span>
    )
  }
  const c = CH[kind ?? '']
  if (!c) return <span className="inline-block w-5 shrink-0" />
  return <span title={c.label} className={`inline-grid h-4 w-5 shrink-0 place-items-center rounded text-[9px] font-bold tracking-[.2px] ${c.cls}`}>{c.code}</span>
}

// Шаблоны ответа — как на макете; нажатие подставляет текст в поле.
// Запасные шаблоны, если общие не загрузились (основные — /api/crm/templates, правятся в списке).
const TEMPLATES = ['Здравствуйте! Подскажите размеры проёма — посчитаю сегодня', 'Пришлите фото места установки', 'Замер бесплатный, когда удобно?', 'Перезвоню в течение 10 минут', 'Срок изготовления 10 рабочих дней']
const isBall = (r: Row, now: number) => r.state === 'none' && r.last_direction === 'out' && r.last_author_kind !== 'bot' && isBallText(r.last_kind, r.last_text) && now - Date.parse(r.last_activity_at) >= BALL_DAYS * 86_400_000

const MSK = 'Europe/Moscow'
const fmtTime = (s: string) => new Date(s).toLocaleTimeString('ru-RU', { timeZone: MSK, hour: '2-digit', minute: '2-digit' })
const fmtDay = (s: string) => new Date(s).toLocaleDateString('ru-RU', { timeZone: MSK, day: 'numeric', month: 'long' })
const dayKey = (s: string) => new Date(s).toLocaleDateString('ru-RU', { timeZone: MSK })
function fmtShort(s: string) {
  return dayKey(s) === dayKey(new Date().toISOString()) ? fmtTime(s) : new Date(s).toLocaleDateString('ru-RU', { timeZone: MSK, day: '2-digit', month: '2-digit' })
}
async function getJson<T>(url: string): Promise<T> {
  const r = await loadJson<T>(url, { cache: 'no-store' })
  if (r.error !== null) throw new Error(r.error)
  return r.data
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
  if (hasPassport(r.last_text)) return who + 'Паспортные данные — скрыты'
  return who + (r.last_text?.replace(/\s+/g, ' ') || 'Вложение')
}

const LEVEL_CLS = {
  ok:   'text-[var(--mg-label3)]',
  warn: 'bg-[var(--mg-orangeBg)] text-[var(--mg-orange)]',
  late: 'bg-[var(--mg-redBg)] text-[var(--mg-red)]',
} as const

function WaitBadge({ row, now }: { row: Row; now: number }) {
  if (!row.waiting_since) return null
  const min = workMinutesBetween(new Date(row.waiting_since), new Date(now))
  const lvl = timerLevel(min, waitKind(row))
  return (
    <span title="Рабочие минуты: 9–18 МСК, выходные не считаются" className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${LEVEL_CLS[lvl]}`}>
      {waitLabel(min, row.waiting_since, new Date(now))}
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
  const [filter, setFilter] = useState<'missed' | 'waiting' | 'ball' | 'all' | 'archive'>('waiting')
  const [archived, setArchived] = useState<Row[] | null>(null)
  const [archErr, setArchErr] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [feed, setFeed] = useState<Feed | null>(null)
  const [feedErr, setFeedErr] = useState<{ id: number; text: string } | null>(null)
  const [staff, setStaff] = useState<Staff[]>([])
  const [tick, setTick] = useState(0)
  const [busy, setBusy] = useState(false)
  const [actErr, setActErr] = useState<string | null>(null)
  const [amo, setAmo] = useState<AmoInfo | null>(null)
  const [health, setHealth] = useState<Health | null>(null)
  const [healthFail, setHealthFail] = useState(false)
  const [pane, setPane] = useState<'chat' | 'card'>('chat')
  const [closeOpen, setCloseOpen] = useState(false)
  const [cursor, setCursor] = useState<number | null>(null)
  const [seeAll, setSeeAll] = useState(false)
  const [summary, setSummary] = useState<(SummaryState & { id: number }) | null>(null)
  const [tasks, setTasks] = useState<{ dealId: number; list: DealTask[] } | null>(null)
  const [reminders, setReminders] = useState<{ id: number; list: Reminder[] } | null>(null)

  // Сторож каналов и скорость первого ответа — раз в 5 минут, этого достаточно для сводки.
  useEffect(() => {
    const load = () => getJson<Health>('/api/crm/inbox/health').then(h => { setHealth(h); setHealthFail(false) }, () => { setHealth(null); setHealthFail(true) })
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
    getJson<{ rows: Row[]; seeAll?: boolean }>('/api/crm/inbox?days=14').then(
      j => { setRows(j.rows); setSeeAll(!!j.seeAll); setErr(null); setNow(Date.now()) },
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
    // Предел 20 с: amo иногда долго отвечает на первый запрос — пишем причину, а не «Ищу…» навсегда.
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), 20_000)
    fetch(`/api/crm/inbox/${selected}/amo`, { cache: 'no-store', signal: ctl.signal })
      .then(async res => { const j = await res.json().catch(() => ({})); if (!res.ok) throw new Error(j.error ?? res.statusText); return j as { noPhone: boolean; amoContactName: string | null; amoEmail?: string | null; deals: AmoDeal[] } })
      .then(
        j => setAmo({ id: selected, noPhone: j.noPhone, amoContactName: j.amoContactName, amoEmail: j.amoEmail, deals: j.deals }),
        e => setAmo({ id: selected, deals: [], error: ctl.signal.aborted ? 'amoCRM не ответил за 20 секунд — откройте клиента ещё раз' : errText(e) }),
      )
      .finally(() => clearTimeout(t))
    return () => { clearTimeout(t); ctl.abort() }
  }, [selected])

  // ИИ-сводка и расчёты клиента: читаем сохранённое (бесплатно), пишет модель только по кнопке.
  useEffect(() => {
    if (!selected) return
    getJson<SummaryState>(`/api/crm/inbox/${selected}/summary`).then(j => setSummary({ ...j, id: selected }), () => setSummary(null))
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
  const ballCount = useMemo(() => (rows ?? []).filter(r => isBall(r, now)).length, [rows, now])
  const shown = useMemo(() => filter === 'archive' ? (archived ?? []) : (rows ?? []).filter(r =>
    filter === 'all' || (filter === 'missed' ? r.state === 'missed' : filter === 'ball' ? isBall(r, now) : !!r.waiting_since)), [rows, archived, filter, now])
  // Архив — клиенты без событий дольше 14 дней: вопрос решён или уже не актуален. Грузится по нажатию.
  const pickFilter = (k: typeof filter) => {
    setFilter(k)
    if (k === 'archive' && !archived) {
      getJson<{ rows: Row[] }>('/api/crm/inbox?archive=1').then(j => { setArchived(j.rows); setArchErr(null) }, e => setArchErr(errText(e)))
    }
  }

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
  const amoName = amo?.id === selected ? cleanName(amo.amoContactName) : null
  const name = feed?.contact.id === selected ? cleanName(feed.contact.name) ?? amoName ?? displayName(null, feed.channels)
    : current ? cleanName(current.name) ?? displayName(null, current.channels) : '…'

  // Дела сделки в приложении — для «Что сейчас» и «Напомнить». У клиента только в amo дел здесь нет.
  const openAppId = feed?.contact.id === selected ? (feed.deals ?? []).find(d => d.system_of_record === 'app' && !d.lost_at && !d.won_at && !d.archived_at)?.id ?? null : null
  const loadTasks = useCallback(() => {
    if (!openAppId) return
    getJson<{ tasks: DealTask[] }>(`/api/crm/deals/${openAppId}/tasks`).then(j => setTasks({ dealId: openAppId, list: j.tasks }), () => setTasks(null))
  }, [openAppId])
  useEffect(() => { loadTasks() }, [loadTasks])
  // Напоминания по клиенту — для тех, у кого нет сделки в приложении (клиент ведётся в amo).
  const loadReminders = useCallback(() => {
    if (!selected) return
    getJson<{ reminders: Reminder[] }>(`/api/crm/inbox/${selected}/reminders`).then(j => setReminders({ id: selected, list: j.reminders }), () => setReminders(null))
  }, [selected])
  useEffect(() => { loadReminders() }, [loadReminders])

  // ---------- Список клиентов: отдельный экран, как список сделок ----------
  if (!selected) {
    const tabs = [['missed', 'Перезвонить', missedCount], ['waiting', 'Ждут ответа', waitingCount], ['ball', 'Мяч у клиента', ballCount], ['all', 'Все', rows?.length ?? 0], ['archive', 'Архив', archived?.length ?? null]] as const
    return (
      <div className="flex h-full justify-center bg-[var(--mg-fill2)] text-[var(--mg-label)]">
        <div className="flex w-full max-w-[880px] flex-col border-x border-[var(--mg-separator)] bg-[var(--mg-surface)]">
          <div className="flex flex-wrap gap-1 border-b border-[var(--mg-separator)] px-2.5 pb-2 pt-2.5">
            {tabs.map(([k, label, n]) => (
              <button key={k} onClick={() => pickFilter(k)}
                className={`inline-flex h-6 items-center gap-[5px] whitespace-nowrap rounded-xl border px-[9px] text-[12px] ${filter === k ? 'border-[var(--mg-label)] bg-[var(--mg-tint)] text-[var(--mg-onTint)]' : 'border-[var(--mg-separator)] bg-[var(--mg-surface)] text-[var(--mg-label2)] hover:border-[var(--mg-label3)]'}`}>
                {label}
                {rows && n != null && <span className={`min-w-[18px] rounded-[9px] px-[5px] text-center text-[11px] font-medium tabular-nums ${filter === k ? 'bg-[var(--mg-onTint)]/25 text-[var(--mg-onTint)]' : k === 'missed' && n ? 'bg-[var(--mg-redBg)] text-[var(--mg-red)]' : 'bg-[var(--mg-separator)] text-[var(--mg-label2)]'}`}>{n}</span>}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 border-b border-[var(--mg-separator)] px-3 py-1.5 text-[12px] text-[var(--mg-label3)]">
            {health
              ? <span>за 7 дней ответили <b className="tabular-nums text-[var(--mg-label)]">{health.stats.within} из {health.stats.episodes}</b> за {SOFT_LIMIT_MIN} мин{health.truncated ? ' · данные неполные' : ''}</span>
              : healthFail ? <span>скорость ответа не загрузилась — обновится через 5 минут</span>
                : <Bar w={210} h={10} />}
            <Help tip={`Таймер — рабочие минуты (${WORK_HOURS.start}–${WORK_HOURS.end} МСК, выходные не считаются). Новый клиент краснеет после ${SOFT_LIMIT_MIN} мин, повторный — янтарный. Без перезвона дольше ${STALE_MISSED_DAYS} дней пропущенный уходит из списка. «Мяч у клиента» — последним было ваше сообщение (не звонок, не прощание и не явное обещание менеджера ответить), клиент молчит ${BALL_DAYS}+ дня.`} />
          </div>
          {health?.silent.map(c => (
            <div key={c.channel} className="mx-3 mt-2 rounded-lg bg-[var(--mg-orangeBg)] px-3 py-2 text-[12px] leading-[1.45] text-[#6b4005]">
              <b>{CH_NAME[c.channel] ?? c.channel} молчит {c.silentWorkDays} раб. дн.</b>
              {c.lastInAt ? ` Последнее — ${new Date(c.lastInAt).toLocaleDateString('ru-RU', { timeZone: MSK, day: 'numeric', month: 'long' })},` : ''} обычно приходит ~{c.perDay} в день. Похоже на обрыв приёма, а не на отсутствие клиентов.
            </div>
          ))}

          <div className="flex-1 overflow-y-auto">
            {err && <LoadFail title={rows ? 'Не обновилось' : 'Не загрузилось'} reason={err} onRetry={() => { setErr(null); setTick(t => t + 1) }} className="m-3" />}
            {!rows && !err && <SkeletonRows n={8} />}
            {filter === 'archive' && archErr && <LoadFail title="Архив не загрузился" reason={archErr} onRetry={() => { setArchErr(null); setArchived(null); pickFilter('archive') }} className="m-3" />}
            {filter === 'archive' && !archived && !archErr && <SkeletonRows n={8} />}
            {filter === 'archive' && archived && archived.length > 0 && <p className="border-b border-[var(--mg-separator)] px-3 py-1.5 text-[12px] text-[var(--mg-label3)]">Клиенты без событий дольше 14 дней (до 90): вопрос решён или уже не актуален. Напишет снова — вернётся во «Входящие» сам.</p>}
            {rows && shown.length === 0 && (filter !== 'archive' || archived) && (
              <p className="p-6 text-center text-[var(--mg-label3)]">{filter === 'missed' ? 'Все пропущенные перезвонены.' : filter === 'waiting' ? 'Никто не ждёт ответа.' : filter === 'ball' ? 'Никто не молчит после вашего ответа.' : filter === 'archive' ? 'В архиве пусто.' : 'За 14 дней обращений нет.'}</p>
            )}
            {shown.map(r => {
              const isNew = r.waiting_since && waitKind(r) === 'new' && !r.has_history
              const ballDays = Math.floor((now - Date.parse(r.last_activity_at)) / 86_400_000)
              return (
                <button
                  key={r.contact_id}
                  onClick={() => open(r.contact_id)}
                  className={`relative grid w-full grid-cols-[20px_1fr_auto] items-center gap-x-2 gap-y-0.5 border-b border-[var(--mg-separator)] px-3 py-2 text-left hover:bg-[var(--mg-fill2)] ${r.contact_id === cursor ? 'bg-[var(--mg-fill)] shadow-[inset_2px_0_0_var(--mg-label)]' : ''}`}
                >
                  <ChBadge kind={r.last_channel} missed={r.state === 'missed'} />
                  <span className="flex min-w-0 items-center gap-1.5 font-semibold">
                    {r.waiting_since && <i className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--mg-tint)]" />}
                    <span className="truncate" title={displayName(r.name, r.channels)}>{displayName(r.name, r.channels)}</span>
                    {isNew && <span className="shrink-0 rounded bg-[var(--mg-tint)] px-1.5 py-px text-[11px] font-normal text-[var(--mg-onTint)]">новый</span>}
                    {!r.owner_name && <span className="shrink-0 rounded bg-[var(--mg-orangeBg)] px-1.5 py-px text-[11px] font-normal text-[var(--mg-orange)]">без отв.</span>}
                    {r.owner_name && <span className="shrink-0 truncate text-[11px] font-normal text-[var(--mg-label3)]">{r.owner_name}</span>}
                  </span>
                  {r.waiting_since
                    ? <WaitBadge row={r} now={now} />
                    : isBall(r, now)
                      ? <span className="shrink-0 rounded bg-[var(--mg-orangeBg)] px-1.5 py-px text-[11px] font-semibold text-[var(--mg-orange)]">{ballDays} дн.</span>
                      : <span className="shrink-0 text-[11px] text-[var(--mg-label3)]">{fmtShort(r.last_activity_at)}</span>}
                  <span title={preview(r)} className="col-start-2 col-end-4 truncate text-[12.5px] text-[var(--mg-label2)]">{preview(r)}</span>
                </button>
              )
            })}
          </div>

          <div className="hidden flex-wrap items-center gap-2.5 border-t border-[var(--mg-separator)] px-3 py-[7px] text-[11px] text-[var(--mg-label3)] md:flex">
            <span className="inline-flex items-center gap-1"><Kbd>J</Kbd><Kbd>K</Kbd> вниз/вверх</span>
            <span className="inline-flex items-center gap-1"><Kbd>Enter</Kbd> открыть</span>
            <span className="inline-flex items-center gap-1"><Kbd>Esc</Kbd> к списку</span>
            <span className="inline-flex items-center gap-1"><Kbd>⌘</Kbd><Kbd>Enter</Kbd> отправить</span>
          </div>
        </div>
      </div>
    )
  }

  // ---------- Карточка клиента: данные слева, переписка справа (как на макете) ----------
  const loaded = feed?.contact.id === selected
  const missedNow = current?.state === 'missed'
  const openApp = loaded ? (feed.deals ?? []).find(d => d.system_of_record === 'app' && !d.lost_at && !d.won_at && !d.archived_at) : undefined
  const stageLine = amo?.id !== selected ? 'Сделка в amoCRM: ищу…'
    : openDeal ? null
      : openApp ? null : 'Сделки ещё нет'
  const orderLine = openDeal ? `${openDeal.name}${openDeal.price ? ` · ${RUB(openDeal.price)}` : ''}` : openApp ? openApp.title ?? openApp.client_name ?? `Сделка #${openApp.id}` : null
  // Следующее дело — ближайшее из дел сделки и напоминаний по клиенту.
  const task = nextTask<{ id: number; title: string; due_at: string; done_at: string | null; src: 'deal' | 'contact' }>([
    ...(tasks && tasks.dealId === openApp?.id ? tasks.list.map(t => ({ ...t, src: 'deal' as const })) : []),
    ...(reminders?.id === selected ? reminders.list.map(r => ({ ...r, src: 'contact' as const })) : []),
  ])
  // Оплата в переписке, а этап amo ещё в «Квалификации»/«Продаже» — менеджер забыл сдвинуть этап.
  const paidMsg = loaded ? paidInChat(feed.items, now) : null
  const paidStage = paidMsg && openDeal && !openDeal.closed && zone != null && zone < 3 ? openDeal.stage : null
  // Откуда пришёл — первое событие ленты (карточка могла появиться позже: импорт переписки). Лента обрезана — «не раньше».
  const firstItem = loaded ? feed.items[0] : undefined
  const firstAt = [firstItem?.occurred_at, loaded ? feed.contact.created_at : undefined].filter((x): x is string => !!x).sort()[0]
  const firstSeen = firstAt ? [`${loaded && feed.hasMore ? 'не позже ' : ''}${fmtDay(firstAt)}`, firstItem?.channel ? CH[firstItem.channel]?.label : null].filter(Boolean).join(' · ') : ''
  const amoWon = amo?.id === selected ? amo.deals.filter(d => d.won).length : 0
  const otherDeals = (amo?.id === selected ? amo.deals.filter(d => d.id !== openDeal?.id).length : 0)
    + (loaded ? (feed.deals ?? []).filter(d => d.system_of_record === 'app').length : 0)
  const appWon = loaded ? (feed.deals ?? []).filter(d => d.won_at).length : 0
  const pastOrders = amo?.id !== selected && !appWon ? '…' : amoWon + appWon > 0 ? `${amoWon + appWon} оплаченн${amoWon + appWon === 1 ? 'ый' : 'ых'}` : 'нет'
  const passportSeen = loaded && feed.items.some(i => hasPassport(i.text))
  return (
    <div className="flex h-full bg-[var(--mg-fill2)] text-[var(--mg-label)]">
      <aside className={`${pane === 'card' ? 'flex' : 'hidden'} w-full flex-col overflow-y-auto border-r border-[var(--mg-separator)] bg-[var(--mg-surface)] md:flex md:w-[380px] md:shrink-0`}>
        <div className="border-b border-[var(--mg-separator)] bg-[var(--mg-tint)] px-3.5 pb-3 pt-3 text-[var(--mg-onTint)]">
          <button onClick={() => open(null)} className="flex w-full items-center gap-1.5 text-[12px] text-[var(--mg-label3)] hover:text-[var(--mg-onTint)]">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M10 3L5 8l5 5" /></svg>Входящие
            <span className="ml-auto hidden items-center gap-[3px] md:inline-flex"><Kbd dark>K</Kbd><Kbd dark>J</Kbd> соседний клиент</span>
          </button>
          <div className="mb-0.5 mt-2 flex items-start gap-2">
            <h2 className="min-w-0 flex-1 truncate text-[18px] font-semibold">{name}</h2>
            {current && <WaitBadge row={current} now={now} />}
          </div>
          {loaded && (
            <div className="truncate text-[12px] tabular-nums text-[var(--mg-label3)]">
              {[...phones.map(p => fmtPhone(p.value)), ...[...new Set(feed.channels.filter(c => c.kind !== 'phone').map(c => CH[c.kind]?.label ?? c.kind))]].join(' · ')}
            </div>
          )}
          {orderLine && <div className="mt-2.5 truncate font-semibold text-[var(--mg-onTint)]" title={orderLine}>{orderLine}</div>}
          <div className="mt-2 flex gap-0.5">
            {[1, 2, 3].map(n => <i key={n} className={`h-[3px] flex-1 rounded-sm ${zone && n <= zone ? 'bg-[var(--mg-fill2)]' : 'bg-[var(--mg-label2)]'}`} />)}
          </div>
          <div className="mt-1 grid grid-cols-3 text-[11px] text-[var(--mg-label2)]">
            {[1, 2, 3].map(n => <span key={n} className={`${n === 2 ? 'text-center' : n === 3 ? 'text-right' : ''} ${zone === n ? 'font-semibold text-[var(--mg-onTint)]' : ''}`}>{ZONE_NAMES[n]}</span>)}
          </div>
          <div className="mt-1 text-[12px] text-[var(--mg-label3)]">
            {stageLine ?? (openDeal ? <>Этап: <b className="font-semibold text-[var(--mg-onTint)]">{openDeal.stage}</b>{zone ? '' : ` · ${openDeal.pipeline}`}</>
              : <>Этап: <b className="font-semibold text-[var(--mg-onTint)]">{openApp?.stage ?? 'открыта'}</b></>)}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {phones[0] && <CallButton phone={`+7${phones[0].value}`} dark={missedNow ? 'pri' : 'plain'} noMobile />}
            {loaded && (openApp
              ? <button onClick={() => router.push(`/crm/deal/${openApp.id}`)} className={DARK_BTN}>Сделка</button>
              : openDeal
                ? <a href={`/crm/lead/${openDeal.id}`} className={`${DARK_BTN} inline-flex items-center`}>Сделка</a>
                : <button onClick={() => router.push(`/crm/pipeline?new=${selected}`)} className={DARK_BTN}>В сделку</button>)}
            <a href="/calculator" className={`${DARK_BTN} inline-flex items-center`}>Посчитать</a>
            {otherDeals > 0 && (
              <button onClick={() => document.getElementById('other-deals')?.scrollIntoView({ behavior: 'smooth', block: 'center' })} className={DARK_BTN}>Другие сделки · {otherDeals}</button>
            )}
            {loaded && !feed.contact.owner_user_id && (
              <button disabled={busy} onClick={() => act({ action: 'take' })} className={`${DARK_BTN} disabled:opacity-50`}>Взять себе</button>
            )}
          </div>
        </div>

        <div className="flex gap-0.5 border-b border-[var(--mg-separator)] bg-[var(--mg-surface)] p-2 md:hidden">
          <div className="flex w-full rounded-[8px] bg-[var(--mg-fill2)] p-0.5">
            <button onClick={() => setPane('chat')} className="flex-1 rounded py-1 text-[12px] text-[var(--mg-label2)]">Переписка</button>
            <button className="flex-1 rounded bg-[var(--mg-surface)] py-1 text-[12px] font-semibold shadow-[0_1px_2px_rgba(0,0,0,.06)]">Клиент</button>
          </div>
        </div>

        {!loaded && feedErr?.id !== selected && (
          <div role="status" aria-label="Загружаю карточку" className="space-y-5 px-3.5 py-3.5">
            {[4, 3, 2].map((n, i) => (
              <div key={i} className="space-y-2.5">
                <Bar w={90} h={9} />
                {Array.from({ length: n }, (_, j) => <div key={j} className="flex gap-3"><Bar w={86} h={10} /><Bar w={`${45 + ((i + j) * 13) % 40}%`} h={10} /></div>)}
              </div>
            ))}
          </div>
        )}
        {loaded && (
          <NowPanel
            line={nowLine({
              state: current?.state ?? null,
              paidStage,
              waitingNew: !!current?.waiting_since && waitKind(current) === 'new' && !current.has_history,
              waitText: current?.waiting_since ? [...feed.items].reverse().find(i => i.direction === 'in' && i.kind === 'message' && i.text)?.text ?? null : null,
              ballDays: current && isBall(current, now) ? Math.floor((now - Date.parse(current.last_activity_at)) / 86_400_000) : null,
              task: task ? { title: task.title, due: fmtDue(task.due_at, now), late: dueState(task.due_at, now) === 'late' } : null,
              aiNext: summary?.id === selected && summary.summary && !summary.stale ? summary.summary.nextStep || null : null,
            })}
            task={task}
            dealId={openApp?.id ?? null}
            contactId={selected}
            now={now}
            onChanged={() => { loadTasks(); loadReminders() }}
          />
        )}

        {loaded && (
          <OrderPanel
            items={feed.items}
            amo={amo?.id === selected ? amo : null}
            openDeal={openDeal}
            appDeals={feed.deals ?? []}
            calcs={summary?.id === selected ? summary.calculations : null}
            openAppId={openApp?.id ?? null}
          />
        )}

        {loaded && (
          <section className="border-b border-[var(--mg-separator)] px-3.5 py-3">
            <div className={SEC}>Клиент</div>
            <dl className="grid grid-cols-[110px_1fr] items-center gap-x-2 gap-y-1.5 text-[12.5px]">
              <dt className="text-[var(--mg-label3)]">Ответственный</dt>
              <dd>
                {seeAll ? (
                  <select
                    value={feed.contact.owner_user_id ?? ''}
                    disabled={busy}
                    onChange={e => act({ action: 'assign', userId: e.target.value || null })}
                    className={`h-7 w-full rounded-[8px] border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-1.5 ${feed.contact.owner_user_id ? '' : 'text-[var(--mg-orange)]'}`}
                  >
                    <option value="">не назначен</option>
                    {staff.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                    {feed.contact.owner_user_id && !staff.some(u => u.id === feed.contact.owner_user_id) && (
                      <option value={feed.contact.owner_user_id}>{feed.contact.owner?.name ?? 'другой сотрудник'}</option>
                    )}
                  </select>
                ) : <span className={feed.contact.owner_user_id ? '' : 'text-[var(--mg-orange)]'}>{feed.contact.owner?.name ?? 'не назначен'}</span>}
              </dd>
              <dt className="text-[var(--mg-label3)]">Каналы</dt>
              <dd className="flex flex-wrap gap-x-3 gap-y-1">
                {feed.channels.map(c => (
                  <span key={`${c.kind}:${c.value}`} className="inline-flex items-center gap-1">
                    <ChBadge kind={c.kind} />
                    <span className="text-[12px] text-[var(--mg-label2)]">{c.label ?? (c.kind === 'phone' || c.kind === 'whatsapp' ? fmtPhone(c.value) : CH[c.kind]?.label ?? c.kind)}</span>
                  </span>
                ))}
              </dd>
              {firstSeen && <><dt className="text-[var(--mg-label3)]">Пришёл</dt><dd className="text-[var(--mg-label2)]">{firstSeen}</dd></>}
              <dt className="text-[var(--mg-label3)]">Прошлые заказы</dt>
              <dd className="text-[var(--mg-label2)]">{pastOrders}</dd>
              {passportSeen && <><dt className="text-[var(--mg-label3)]">Документы</dt><dd className="text-[var(--mg-label2)]">паспорт в переписке — скрыт</dd></>}
            </dl>
            {actErr && <p className="mt-2 text-[var(--mg-red)]">Не сохранилось: {actErr}</p>}
          </section>
        )}

        <SummaryPanel key={selected} id={selected} st={summary?.id === selected ? summary : null} onWritten={j => setSummary({ ...j, id: selected })} />
        <IvanPanel key={`ivan-${selected}`} id={selected} />
      </aside>

      <section className={`${pane === 'chat' ? 'flex' : 'hidden'} min-w-0 flex-1 flex-col bg-[var(--mg-fill2)] md:flex`}>
        <header className="flex min-h-[52px] flex-wrap items-center gap-2.5 border-b border-[var(--mg-separator)] bg-[var(--mg-surface)] px-2.5 py-2 md:px-4">
          <button onClick={() => open(null)} className="grid h-7 w-7 place-items-center rounded-[8px] md:hidden">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M10 3L5 8l5 5" /></svg>
          </button>
          <ChBadge kind={current?.last_channel ?? null} missed={missedNow} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[14px] font-semibold">{name}</div>
            <div className="truncate text-[12px] tabular-nums text-[var(--mg-label3)]">
              {phones[0] ? fmtPhone(phones[0].value) : ''}{openDeal ? ` · ${openDeal.stage}` : openApp?.stage ? ` · ${openApp.stage}` : ''}
            </div>
          </div>
          <div className="relative flex items-center gap-1.5">
            {phones[0] && <span className="md:hidden"><CallButton phone={`+7${phones[0].value}`} primary={missedNow} noMobile /></span>}
            {current?.waiting_since && (
              <>
                <button disabled={busy} onClick={() => setCloseOpen(o => !o)} className="inline-flex h-7 items-center gap-1.5 rounded-[8px] border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-2.5 hover:bg-[var(--mg-fill2)] disabled:opacity-50">
                  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M3 8.5l3.2 3L13 4.5" /></svg>Закрыть
                </button>
                {closeOpen && <CloseMenu onPick={note => { setCloseOpen(false); act({ action: 'close', note }) }} />}
              </>
            )}
          </div>
          <div className="flex w-full rounded-[8px] bg-[var(--mg-fill2)] p-0.5 md:hidden">
            <button className="flex-1 rounded bg-[var(--mg-surface)] py-1 text-[12px] font-semibold shadow-[0_1px_2px_rgba(0,0,0,.06)]">Переписка</button>
            <button onClick={() => setPane('card')} className="flex-1 rounded py-1 text-[12px] text-[var(--mg-label2)]">Клиент</button>
          </div>
        </header>

        <div className="flex flex-1 flex-col gap-1.5 overflow-y-auto p-3 md:px-5 md:py-4">
          {feedErr?.id === selected && <LoadFail title="Переписка не загрузилась" reason={feedErr.text} onRetry={() => { setFeedErr(null); setTick(t => t + 1) }} />}
          {feedLoading && <FeedSkeleton />}
          {loaded && (
            <>
              {feed.hasMore && <p className="self-center text-[11px] text-[var(--mg-label3)]">Показаны последние 300 событий</p>}
              {feed.items.map((it, i) => {
                const prev = feed.items[i - 1]
                const newDay = !prev || dayKey(prev.occurred_at) !== dayKey(it.occurred_at)
                return (
                  <div key={it.id} className="flex flex-col">
                    {newDay && <div className="mb-0.5 mt-2 self-center text-[11px] text-[var(--mg-label3)]">{fmtDay(it.occurred_at)}</div>}
                    <FeedItem it={it} />
                  </div>
                )
              })}
              <div ref={bottomRef} />
            </>
          )}
        </div>

        <Composer key={selected} id={selected} enabled={loaded && !!feed.replyEnabled} channels={[...(loaded ? feed.channels : current?.channels ?? []), ...(amo?.id === selected && amo.amoEmail ? [{ kind: 'email', value: amo.amoEmail, label: null }] : [])]} lastChannel={current?.last_channel ?? null} clientName={loaded ? feed.contact.name : current?.name ?? null} onSent={() => setTick(t => t + 1)} />
      </section>
    </div>
  )
}

function Help({ tip }: { tip: string }) {
  return (
    <span className="group relative ml-auto inline-grid h-4 w-4 shrink-0 cursor-help place-items-center rounded-full border border-[var(--mg-separator)] text-[10px] text-[var(--mg-label3)]">
      ?
      <span className="pointer-events-none absolute right-0 top-5 z-20 hidden w-[260px] rounded-[8px] bg-[var(--mg-tint)] px-2.5 py-2 text-[12px] font-normal normal-case leading-[1.4] tracking-normal text-[var(--mg-onTint)] group-hover:block">{tip}</span>
    </span>
  )
}

const DARK_BTN = 'h-6 rounded-[8px] border border-[var(--mg-label2)] bg-[var(--mg-tint)] px-2 text-[12px]'
const SEC = 'mb-2 text-[11px] font-semibold uppercase tracking-[.4px] text-[var(--mg-label3)]'
const LIGHT_BTN = 'h-6 rounded-[8px] border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-2 text-[12px] hover:bg-[var(--mg-fill2)] disabled:opacity-50'

// «Что сейчас» — одна строка, что сделать с клиентом. Правило — lib/crm/clientCard.ts (nowLine).
// Напоминание — дело сделки в приложении (CRM 10.1), у клиента без сделки — напоминание по клиенту (contact_reminders).
const NOW_CLS = { red: 'bg-[var(--mg-redBg)] text-[var(--mg-red)]', amber: 'bg-[var(--mg-orangeBg)] text-[#6b4005]', plain: 'bg-[var(--mg-surface)] text-[var(--mg-label)]' } as const
function NowPanel({ line, task, dealId, contactId, now, onChanged }: {
  line: ReturnType<typeof nowLine>; task: { id: number; title: string; src: 'deal' | 'contact' } | null
  dealId: number | null; contactId: number; now: number; onChanged: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [pick, setPick] = useState(false)
  const send = (url: string, method: string, body: unknown) => {
    setBusy(true); setErr(null)
    fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(async r => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? r.statusText) })
      .then(() => { setPick(false); onChanged() }, e => setErr(errText(e)))
      .finally(() => setBusy(false))
  }
  return (
    <section className={`border-b border-[var(--mg-separator)] px-3.5 py-3 ${NOW_CLS[line.tone]}`}>
      <div className="mb-1 text-[11px] font-semibold uppercase tracking-[.4px] opacity-70">Что сейчас</div>
      <div className="text-[13.5px] font-semibold leading-snug">{line.title}</div>
      {line.detail && <div className="mt-0.5 text-[12.5px] leading-snug opacity-90">{line.detail}</div>}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {task && (
          <button disabled={busy} className={LIGHT_BTN}
            onClick={() => task.src === 'deal'
              ? send(`/api/crm/tasks/${task.id}`, 'PATCH', { done: true })
              : send(`/api/crm/inbox/${contactId}/reminders`, 'PATCH', { id: task.id, done: true })}>
            Сделано: {task.title}
          </button>
        )}
        {pick
          ? <>
              {quickDue(now).map(q => (
                <button key={q.label} disabled={busy} className={LIGHT_BTN}
                  onClick={() => dealId
                    ? send(`/api/crm/deals/${dealId}/tasks`, 'POST', { kind: 'message', title: 'Напомнить клиенту о себе', due_at: q.at })
                    : send(`/api/crm/inbox/${contactId}/reminders`, 'POST', { title: 'Напомнить клиенту о себе', due_at: q.at })}>{q.label}</button>
              ))}
              <button onClick={() => setPick(false)} className={LIGHT_BTN}>Отмена</button>
            </>
          : <button onClick={() => setPick(true)} className={LIGHT_BTN}>Напомнить…</button>}
      </div>
      {err && <p className="mt-1 text-[12px] text-[var(--mg-red)]">Не сохранилось: {err}</p>}
    </section>
  )
}

// «Заказ» — что известно о заказе и чего не хватает: изделие, размеры и фото из переписки, расчёты, бюджет и сделки amo.
const SIZE_RE = /(\d{3,4})\s*(?:[xхX×*]|на)\s*(\d{3,4})/g
function OrderPanel({ items, amo, openDeal, appDeals, calcs, openAppId }: {
  items: Item[]; amo: AmoInfo | null; openDeal: AmoDeal | null; appDeals: AppDeal[]; calcs: SummaryState['calculations'] | null
  openAppId: number | null
}) {
  const sizes = [...new Set(items.filter(i => i.direction === 'in' && i.text && !hasPassport(i.text)).flatMap(i => [...i.text!.matchAll(SIZE_RE)].map(m => `${m[1]} × ${m[2]}`)))].slice(-6)
  const photos = items.filter(i => i.direction === 'in').flatMap(i => (i.attachments ?? []).filter(a => a.uri && (a.kind ?? a.type) === 'image').map(a => a.uri!)).slice(-8)
  const app = appDeals.filter(d => d.system_of_record === 'app')
  const otherAmo = (amo?.deals ?? []).filter(d => d.id !== openDeal?.id)
  const MISS = 'text-[var(--mg-orange)]'
  return (
    <section className="border-b border-[var(--mg-separator)] px-3.5 py-3">
      <div className={`${SEC} flex items-center gap-1.5`}>Заказ<Help tip="Размеры подхватываются из сообщений клиента (1200×1950, «1200 на 1950»), фото — из вложений. Расчёты — по телефону клиента. Сделки и бюджет — из amoCRM, только чтение." /></div>
      <dl className="grid grid-cols-[110px_1fr] gap-x-2 gap-y-1.5 text-[12.5px]">
        <dt className="text-[var(--mg-label3)]">Изделие</dt>
        <dd>{openDeal?.name ?? app[0]?.title ?? <span className={MISS}>не ясно — уточнить</span>}</dd>
        <dt className="text-[var(--mg-label3)]">Размеры</dt>
        <dd className="tabular-nums">{sizes.length ? sizes.join(', ') : <span className={MISS}>нет — спросить</span>}</dd>
        <dt className="text-[var(--mg-label3)]">Фото</dt>
        <dd>{photos.length
          ? <span className="flex flex-wrap gap-1">{photos.map(u => (
              <a key={u} href={u} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={u} alt="" className="h-10 w-10 rounded object-cover" />
              </a>
            ))}</span>
          : <span className={MISS}>нет — попросить</span>}</dd>
        <dt className="text-[var(--mg-label3)]">Расчёты, КП</dt>
        <dd>{calcs == null ? <span className="text-[var(--mg-label3)]">…</span> : calcs.length === 0 ? <span className={MISS}>нет — посчитать</span>
          : <span className="flex flex-col">{calcs.slice(0, 3).map(c => (
              <a key={c.id} href={`/calculations/${c.id}`} className="truncate hover:underline">{c.order_number ?? `№${c.id}`} · {c.product_type ?? 'изделие'}{c.final_price ? ` · ${RUB(c.final_price)}` : ''}</a>
            ))}{calcs.length > 3 && <span className="text-[var(--mg-label3)]">и ещё {calcs.length - 3}</span>}</span>}</dd>
        {/* КП → Договор → Счёт → Акт открытой сделки приложения; клик — вкладка «Документы» сделки. */}
        {openAppId && <><dt className="text-[var(--mg-label3)]">Документы</dt><dd><DealDocsMini dealId={openAppId} /></dd></>}
        {openDeal?.price ? <><dt className="text-[var(--mg-label3)]">Бюджет</dt><dd className="tabular-nums">{RUB(openDeal.price)} <span className="text-[var(--mg-label3)]">из amo</span></dd></> : null}
        {openDeal?.responsible && <><dt className="text-[var(--mg-label3)]">В amo ведёт</dt><dd>{openDeal.responsible}</dd></>}
      </dl>
      {amo?.error && <p className="mt-2 text-[12px] text-[var(--mg-red)]">Сделки amo не загрузились: {amo.error}</p>}
      {!amo && <p className="mt-2 text-[12px] text-[var(--mg-label3)]">Ищу сделки в amoCRM…</p>}
      {(otherAmo.length > 0 || app.length > 0) && (
        <div id="other-deals" className="mt-2.5 scroll-mt-4 border-t border-[var(--mg-separator)] pt-2">
          <div className="mb-1 text-[11px] text-[var(--mg-label3)]">Другие сделки</div>
          {app.map(d => (
            <a key={`a${d.id}`} href={`/crm/deal/${d.id}`} className="flex justify-between gap-2 py-0.5 text-[12.5px] hover:underline">
              <span className="truncate">{d.title || d.client_name || `Сделка #${d.id}`}</span>
              <span className="shrink-0 text-[var(--mg-label3)]">{d.lost_at ? 'не реализовано' : d.won_at ? 'реализовано' : d.stage ?? 'открыта'}</span>
            </a>
          ))}
          {otherAmo.slice(0, 4).map(d => (
            <a key={d.id} href={`/crm/lead/${d.id}`} className="flex justify-between gap-2 py-0.5 text-[12.5px] hover:underline">
              <span className="truncate">{d.name}</span><span className="shrink-0 text-[var(--mg-label3)]">{d.stage}</span>
            </a>
          ))}
          {otherAmo.length > 4 && <div className="text-[11px] text-[var(--mg-label3)]">и ещё {otherAmo.length - 4} в amoCRM</div>}
        </div>
      )}
    </section>
  )
}

const ZONE_NAMES: Record<number, string> = { 1: 'Квалификация', 2: 'Продажа', 3: 'Производство' }

function Kbd({ children, dark }: { children: React.ReactNode; dark?: boolean }) {
  return <kbd className={`rounded border border-b-2 px-1 font-sans text-[10px] ${dark ? 'border-[var(--mg-label2)] bg-[var(--mg-tint)] text-[var(--mg-label3)]' : 'border-[var(--mg-separator)] bg-[var(--mg-surface)] text-[var(--mg-label2)]'}`}>{children}</kbd>
}

// Причина закрытия без ответа — выбором, а не окном браузера; своя — строкой и Enter.
function CloseMenu({ onPick }: { onPick: (note: string) => void }) {
  const [other, setOther] = useState('')
  return (
    <div className="absolute right-0 top-9 z-30 w-72 rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] p-1.5 text-[13px] shadow-lg">
      <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--mg-label3)]">Почему закрыть без ответа?</div>
      {CLOSE_REASONS.map(r => (
        <button key={r} onClick={() => onPick(r)} className="block w-full rounded px-2 py-1.5 text-left hover:bg-[var(--mg-fill2)]">{r}</button>
      ))}
      <input
        autoFocus={false}
        value={other}
        onChange={e => setOther(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && other.trim()) onPick(other.trim()) }}
        placeholder="Своя причина и Enter"
        className="mt-1 w-full rounded border border-[var(--mg-separator)] px-2 py-1 outline-none focus:border-[var(--mg-label3)]"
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
          return <a key={i} href={a.uri} target="_blank" rel="noreferrer"><img src={a.uri} alt="" className="max-h-60 rounded-[8px]" /></a>
        }
        if (kind === 'audio') return <audio key={i} controls preload="none" src={a.uri} className="h-9 w-60" />
        return <a key={i} href={a.uri} target="_blank" rel="noreferrer" className="block text-[13px] underline">{kind === 'video' ? 'Видео' : a.name ?? 'Файл'} ↗</a>
      })}
    </div>
  )
}

function FeedItem({ it }: { it: Item }) {
  const [reveal, setReveal] = useState(false)
  if (it.kind === 'system') {
    return (
      <span className="self-center rounded-xl border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-2.5 py-[3px] text-[12px] text-[var(--mg-label2)]">
        {it.text}{it.author_name ? ` · ${it.author_name}` : ''} · {fmtTime(it.occurred_at)}
      </span>
    )
  }
  if (it.kind === 'note') {
    return (
      <div className="max-w-[92%] self-center whitespace-pre-wrap break-words rounded-[10px] border border-[#ecd9a8] bg-[#fdf8ec] px-2.5 py-[7px] md:max-w-[76%]">
        <div className="mb-0.5 text-[10.5px] font-semibold uppercase tracking-[.4px] text-[var(--mg-orange)]">Примечание · клиент не видит</div>
        {it.text && <div>{it.text}</div>}
        <Attachments list={it.attachments} />
        <span className="mt-0.5 block text-right text-[10.5px] text-[var(--mg-label3)]">{fmtTime(it.occurred_at)}{it.author_name ? ` · ${it.author_name}` : ''}</span>
      </div>
    )
  }
  if (it.kind === 'call') {
    const missed = it.direction === 'in' && Number(it.meta?.talk_sec ?? 0) === 0
    return (
      <span className={`inline-flex items-center gap-1.5 self-center rounded-xl border px-2.5 py-[3px] text-[12px] ${missed ? 'border-[#f4c9c4] bg-[var(--mg-redBg)] text-[var(--mg-red)]' : 'border-[var(--mg-separator)] bg-[var(--mg-surface)] text-[var(--mg-label2)]'}`}>
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d={PHONE_PATH} />{missed && <path d="M10 2l4 4M14 2l-4 4" />}</svg>
        {callText(it.direction, it.meta)} · {fmtTime(it.occurred_at)}
      </span>
    )
  }
  const out = it.direction === 'out'
  const bot = out && it.author_kind === 'bot'
  const ch = CH[it.channel ?? '']
  const who = out ? (bot ? 'Бот' : it.author_name ?? 'Менеджер') : null
  return (
    <div className={`max-w-[84%] whitespace-pre-wrap break-words rounded-[10px] border px-2.5 py-[7px] md:max-w-[68%] ${out ? `self-end ${bot ? 'border-[var(--mg-label2)] bg-[var(--mg-label2)]' : 'border-[var(--mg-tint)] bg-[var(--mg-tint)]'} text-[var(--mg-onTint)]` : 'self-start border-[var(--mg-separator)] bg-[var(--mg-surface)]'}`}>
      {it.text && (hasPassport(it.text) && !reveal
        ? <button onClick={() => setReveal(true)} className="text-left text-[12.5px] italic opacity-80 hover:underline">Паспортные данные скрыты — показать</button>
        : <div>{it.text}</div>)}
      {/* Тексты исходящих Wazzup пишутся в базу с 13.10 (С1); у более ранних есть только факт ответа. */}
      {!it.text && !it.attachments?.length && <div className="text-[12.5px] italic opacity-60">{out ? 'Текст не сохранён — ответ до 13.10' : 'Без текста'}</div>}
      <Attachments list={it.attachments} />
      <span className={`mt-0.5 block text-right text-[10.5px] ${out ? 'text-[var(--mg-label3)]' : 'text-[var(--mg-label3)]'}`}>{ch ? `${ch.label} · ` : ''}{fmtTime(it.occurred_at)}{who ? ` · ${who}` : ''}</span>
    </div>
  )
}

const RUB = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`

// Фото к примечанию сжимаем в браузере до ≈2 Мпикс JPEG: у сервера лимит 4,5 МБ на запрос.
async function toJpeg(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file)
  const k = photoScale(bmp.width, bmp.height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * k)
  canvas.height = Math.round(bmp.height * k)
  canvas.getContext('2d')?.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  return new Promise((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error('jpeg'))), 'image/jpeg', PHOTO_JPEG_QUALITY))
}

// Поле внизу переписки, как в amo: «Чат» — канал клиента на выбор (WhatsApp, Telegram, MAX, Авито, почта),
// «Примечание» — запись в карточке для сотрудников, клиенту не уходит. Пока владелец не включил
// отправку (CRM_REPLY_ENABLED), чат копирует текст — отвечать в amoCRM; почта открывает письмо у сотрудника.
function Composer({ id, enabled, channels, lastChannel, clientName, onSent }: { id: number; enabled: boolean; channels: Channel[]; lastChannel: string | null; clientName: string | null; onSent: () => void }) {
  const [tpl, setTpl] = useState<{ list: ReplyTemplate[]; canShared: boolean; me: string | null } | null>(null)
  const [tplEdit, setTplEdit] = useState(false)
  useEffect(() => {
    let live = true
    getJson<{ templates: ReplyTemplate[]; canShared: boolean; me: string | null }>('/api/crm/templates')
      .then(j => { if (live) setTpl({ list: j.templates, canShared: j.canShared, me: j.me }) }, () => {})
    return () => { live = false }
  }, [])
  const tplTexts = tpl?.list.length ? tpl.list.map(t => t.text) : TEMPLATES
  const options = chatOptions(channels)
  const [mode, setMode] = useState<'chat' | 'note'>('chat')
  const [picked, setChat] = useState<ChatKind | null>(null)
  // Каналы приходят из строки списка, потом из карточки — выбор по умолчанию считается заново, пока менеджер не выбрал сам.
  const chat = picked && options.some(o => o.kind === picked) ? picked : defaultChat(options, lastChannel)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [files, setFiles] = useState<NoteFile[]>([])
  const [uploading, setUploading] = useState(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const opt = options.find(o => o.kind === chat) ?? null

  const addFiles = async (list: FileList | null) => {
    if (!list?.length) return
    setErr(null)
    const take = [...list].slice(0, Math.max(0, MAX_NOTE_FILES - files.length))
    if (take.length < list.length) setErr(`К примечанию — не больше ${MAX_NOTE_FILES} файлов`)
    for (const f of take) {
      setUploading(n => n + 1)
      try {
        let body: Blob = f
        let name = f.name
        if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) {
          try { body = await toJpeg(f); name = f.name.replace(/\.[^.]*$/, '') + '.jpg' } catch { throw new Error(`${f.name}: браузер не открыл фото — сохраните его как JPEG`) }
        }
        const fd = new FormData()
        fd.append('file', body, name)
        const r = await fetch(`/api/crm/inbox/${id}/note/file`, { method: 'POST', body: fd })
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(`${f.name}: ${j.error ?? `ошибка ${r.status}`}`)
        setFiles(prev => [...prev, j as NoteFile])
      } catch (e) {
        setErr(errText(e))
      } finally {
        setUploading(n => n - 1)
      }
    }
  }
  const flash = (m: string) => { setDone(m); setTimeout(() => setDone(null), 2500) }
  const canSend = enabled && !!opt?.viaWazzup

  const submit = () => {
    const t = text.trim()
    if (busy || uploading > 0) return
    if (!t && !(mode === 'note' && files.length)) return
    setErr(null)
    if (mode === 'note') {
      setBusy(true)
      fetch(`/api/crm/inbox/${id}/note`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: t, files }) })
        .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? r.statusText); setText(''); setFiles([]); flash('Сохранено'); onSent() })
        .catch(e => setErr(`Не сохранено: ${errText(e)}`))
        .finally(() => setBusy(false))
      return
    }
    if (opt?.kind === 'email') { window.location.assign(mailtoHref(opt.value, t)); return }
    if (!canSend) {
      navigator.clipboard?.writeText(t).then(() => flash('Скопировано'), () => setErr('Не скопировалось — выделите текст вручную'))
      return
    }
    setBusy(true)
    fetch(`/api/crm/inbox/${id}/reply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: t, channel: opt?.kind }) })
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? r.statusText); setText(''); onSent() })
      .catch(e => setErr(`Не отправлено: ${errText(e)}`))
      .finally(() => setBusy(false))
  }

  const note = mode === 'note'
  const action = note ? (busy ? 'Сохраняю…' : 'Сохранить')
    : opt?.kind === 'email' ? 'Открыть письмо'
    : canSend ? (busy ? 'Отправляю…' : 'Отправить') : 'Скопировать'
  const hint = note ? 'Примечание и файлы видят сотрудники в карточке клиента, клиенту не уходит'
    : !opt ? 'У клиента нет мессенджера или почты — только звонок; можно оставить примечание'
    : opt.kind === 'email' ? `Письмо откроется в вашей почте на ${opt.value}`
    : opt.kind === 'avito' ? 'Авито — текст копируется, ответьте в Авито или amoCRM'
    : canSend ? `Уйдёт в ${opt.label}` : `Отправка из приложения выключена: текст копируется, ответьте в ${opt.label} через amoCRM`
  const tab = (v: 'chat' | 'note', l: string) => (
    <button onClick={() => { setMode(v); setErr(null) }} aria-pressed={mode === v}
      className={`rounded px-2.5 py-0.5 ${mode === v ? 'bg-[var(--mg-surface)] font-semibold shadow-[0_1px_2px_rgba(0,0,0,.06)]' : 'text-[var(--mg-label2)]'}`}>{l}</button>
  )

  return (
    <footer className="border-t border-[var(--mg-separator)] bg-[var(--mg-surface)] px-3 pb-2.5 pt-2">
      <div className="mb-2 flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
        <span className="inline-flex shrink-0 rounded-[8px] bg-[var(--mg-fill)] p-0.5 text-[12px]">{tab('chat', 'Чат')}{tab('note', 'Примечание')}</span>
        {!note && options.map(o => (
          <button key={o.kind} onClick={() => setChat(o.kind)} aria-pressed={chat === o.kind} title={o.kind === 'email' ? o.value : o.label}
            className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-[8px] border px-1.5 text-[12px] ${chat === o.kind ? 'border-[var(--mg-label)] bg-[var(--mg-surface)] font-semibold' : 'border-[var(--mg-separator)] bg-[var(--mg-surface)] text-[var(--mg-label2)] hover:border-[var(--mg-label3)]'}`}>
            <ChBadge kind={o.kind} />{o.label}
          </button>
        ))}
      </div>
      {!note && (
        <div className="flex gap-1.5 overflow-x-auto pb-2 [scrollbar-width:none]">
          {tplTexts.map(t => {
            const filled = fillTemplate(t, { client: clientName, manager: tpl?.me })
            return <button key={t} onClick={() => setText(filled)} title={t} className="inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-xl border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-[9px] text-[12px] text-[var(--mg-label2)] hover:border-[var(--mg-label3)]">{filled}</button>
          })}
          {tpl && <button onClick={() => setTplEdit(true)} className="inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-xl px-[9px] text-[12px] text-[var(--mg-blue)] hover:underline">Шаблоны…</button>}
        </div>
      )}
      {tplEdit && tpl && <TemplatesEditor init={tpl} onClose={list => { setTpl(t => t && list ? { ...t, list } : t); setTplEdit(false) }} />}
      {err && <p className="mb-1 text-[12px] text-[var(--mg-red)]">{err}</p>}
      {note && (files.length > 0 || uploading > 0) && (
        <div className="mb-1.5 flex flex-wrap gap-1.5">
          {files.map(f => (
            <span key={f.path} className="inline-flex h-6 max-w-[220px] items-center gap-1 rounded-[8px] border border-[#ecd9a8] bg-[#fdf8ec] px-1.5 text-[12px]">
              <span className="truncate">{f.name}</span>
              <button onClick={() => setFiles(prev => prev.filter(x => x.path !== f.path))} aria-label={`Убрать ${f.name}`} className="text-[var(--mg-label3)] hover:text-[var(--mg-label)]">×</button>
            </span>
          ))}
          {uploading > 0 && <span className="inline-flex h-6 items-center text-[12px] text-[var(--mg-label3)]">Загружаю {uploading}…</span>}
        </div>
      )}
      <div className={`flex items-end gap-2 rounded-lg border py-1.5 pl-2.5 pr-1.5 ${note ? 'border-[#ecd9a8] bg-[#fdf8ec] focus-within:border-[var(--mg-orange)]' : 'border-[var(--mg-separator)] focus-within:border-[var(--mg-label3)]'}`}>
        {note && (
          <>
            <input ref={fileInput} type="file" multiple accept="image/*,application/pdf" className="hidden" onChange={e => { addFiles(e.target.files); e.target.value = '' }} />
            <button onClick={() => fileInput.current?.click()} disabled={files.length >= MAX_NOTE_FILES} title="Приложить фото или PDF" aria-label="Приложить файл"
              className="grid h-7 w-7 shrink-0 place-items-center rounded-[8px] text-[var(--mg-label2)] hover:bg-[#f3ead2] disabled:opacity-40">
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M13.5 7.5l-5.6 5.6a3.5 3.5 0 01-5-5l6-6a2.3 2.3 0 013.3 3.3l-6 6a1.2 1.2 0 01-1.7-1.7l5.5-5.5" /></svg>
            </button>
          </>
        )}
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit() }}
          maxLength={4000}
          placeholder={note ? 'Примечание для сотрудников…' : opt ? `Сообщение в ${opt.label}…` : 'Сообщение…'}
          className="h-10 flex-1 resize-none bg-transparent leading-[1.4] outline-none"
        />
        <Dictation key={mode + ':' + chat} onText={speech => setText(current => [current.trimEnd(), speech].filter(Boolean).join(' '))} />
        <button onClick={submit} disabled={busy || uploading > 0 || (!text.trim() && !(note && files.length)) || (!note && !opt)}
          className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[8px] border border-[var(--mg-tint)] bg-[var(--mg-tint)] px-2.5 text-[var(--mg-onTint)] hover:bg-[var(--mg-tint)] disabled:opacity-40">
          {done ?? action}
        </button>
      </div>
      <div className="mt-1.5 flex items-center gap-2 text-[11px] text-[var(--mg-label3)]">
        <span className="min-w-0">{hint}</span>
        <span className="ml-auto hidden shrink-0 md:inline"><Kbd>⌘</Kbd> <Kbd>Enter</Kbd> {note ? 'сохранить' : action.toLowerCase()} · <Kbd>Esc</Kbd> к списку</span>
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
function SummaryPanel({ id, st, onWritten }: { id: number; st: SummaryState | null; onWritten: (j: SummaryState) => void }) {
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)

  const write = () => {
    setBusy(true); setErr(null)
    fetch(`/api/crm/inbox/${id}/summary`, { method: 'POST' })
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? r.statusText); onWritten(j as SummaryState); setOpen(true) })
      .catch(e => setErr(errText(e)))
      .finally(() => setBusy(false))
  }

  const s = st?.summary
  return (
    <div className="border-b border-[var(--mg-separator)] px-3.5 py-3 text-[12.5px]">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => setOpen(o => !o)} className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[.4px] text-[var(--mg-label3)]">
          {open ? '▾' : '▸'}
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"><path d="M8 1.5l1.6 4.4L14 7.5l-4.4 1.6L8 13.5 6.4 9.1 2 7.5l4.4-1.6z" /></svg>
          ИИ-сводка
        </button>
        {st?.createdAt && <span className="text-[11px] text-[var(--mg-label3)]">написана {fmtShort(st.createdAt)} по {st.eventsUsed} событиям{st.stale ? ' · есть новые сообщения' : ''}</span>}
        <button onClick={write} disabled={busy || !st} title="Платный вызов модели" className="ml-auto h-6 rounded-[8px] border border-[var(--mg-separator)] px-2 text-[12px] text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)] disabled:opacity-50">
          {busy ? 'Пишу…' : s ? (st?.stale ? 'Обновить' : 'Написать заново') : 'Написать сводку'}
        </button>
      </div>
      {err && <p className="mt-1 text-[12px] text-[var(--mg-red)]">{err}</p>}
      {open && s && (
        <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[13px]">
          <dt className="text-[var(--mg-label3)]">Кто</dt><dd>{s.who || 'не сказано'}</dd>
          <dt className="text-[var(--mg-label3)]">Хочет</dt><dd>{s.wants || 'не сказано'}</dd>
          <dt className="text-[var(--mg-label3)]">Где сейчас</dt><dd>{s.stage || 'не сказано'}</dd>
          <dt className="text-[var(--mg-label3)]">Дальше</dt><dd className="font-medium">{s.nextStep || '—'}</dd>
          {s.risks.length > 0 && <><dt className="text-[var(--mg-label3)]">Риски</dt><dd className="text-[var(--mg-orange)]">{s.risks.join(' · ')}</dd></>}
        </dl>
      )}
    </div>
  )
}

type IvanQual = {
  based_on_at: string; messages_used: number; product: string | null; sizes: string | null; city: string | null; phone: string | null
  heat: 'cold' | 'warm' | 'hot' | null; readiness: number | null; core_done: number | null; core_total: number | null; reason: string | null
  handoff_note: string | null; handoff_deal_id: number | null; handoff_inquiry_id: number | null
  missing: string[]; draft: string | null; needs_human: boolean; disqualified: boolean; updated_at: string
}
const HEAT: Record<string, { label: string; cls: string }> = {
  hot: { label: 'горячий', cls: 'text-[var(--mg-red)]' },
  warm: { label: 'тёплый', cls: 'text-[var(--mg-orange)]' },
  cold: { label: 'холодный', cls: 'text-[var(--mg-label2)]' },
}

// Квалификация нового обращения Иваном в тени (решение владельца 09.12.2026). Пишет крон
// раз в 10 минут; клиенту ничего не уходит. У текущих клиентов карточки нет — Иван их не ведёт.
function IvanPanel({ id }: { id: number }) {
  const [q, setQ] = useState<IvanQual | null>(null)
  const [open, setOpen] = useState(true)
  useEffect(() => {
    let live = true
    getJson<{ qual: IvanQual | null }>(`/api/crm/inbox/${id}/ivan`).then(j => { if (live) setQ(j.qual) }, () => { if (live) setQ(null) })
    return () => { live = false }
  }, [id])
  if (!q) return null
  const heat = q.disqualified ? { label: 'не наш клиент', cls: 'text-[var(--mg-label3)]' } : HEAT[q.heat ?? 'cold']
  return (
    <div className="border-b border-[var(--mg-separator)] px-3.5 py-3 text-[12.5px]">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => setOpen(o => !o)} className="text-[11px] font-semibold uppercase tracking-[.4px] text-[var(--mg-label3)]">
          {open ? '▾' : '▸'} Иван · квалификация
        </button>
        <span className={`text-[12px] font-medium ${heat.cls}`}>{heat.label}</span>
        <span className="ml-auto text-[11px] text-[var(--mg-label3)]">тень · клиенту не отправлено · {fmtShort(q.updated_at)}</span>
      </div>
      {open && (
        <>
          <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[13px]">
            <dt className="text-[var(--mg-label3)]">Изделие</dt><dd>{q.product || 'не сказано'}</dd>
            <dt className="text-[var(--mg-label3)]">Размеры</dt><dd>{q.sizes || 'не сказано'}</dd>
            <dt className="text-[var(--mg-label3)]">Где</dt><dd>{q.city || 'не сказано'}</dd>
            <dt className="text-[var(--mg-label3)]">Собрано</dt><dd>{q.core_done ?? 0} из {q.core_total ?? 6}{q.needs_human ? ' · просит человека' : ''}</dd>
            {q.missing.length > 0 && <><dt className="text-[var(--mg-label3)]">Не хватает</dt><dd className="text-[var(--mg-orange)]">{q.missing.join(' · ')}</dd></>}
          </dl>
          {q.handoff_note && <p className="mt-2">{q.handoff_note}</p>}
          {q.handoff_deal_id && <Link href={`/deal/${q.handoff_deal_id}`} className="underline">Смета в сделке №{q.handoff_deal_id}</Link>}
          {q.handoff_inquiry_id && <Link href="/b2b-crm/inquiries" className="underline">Заявка B2B №{q.handoff_inquiry_id}</Link>}
          {q.draft && (
            <div className="mt-2 rounded-[10px] border border-dashed border-[var(--mg-separator)] bg-[var(--mg-fill2)] px-2.5 py-2 text-[13px]">
              <p className="mb-0.5 text-[11px] text-[var(--mg-label3)]">Иван ответил бы (не отправлено):</p>
              {q.draft}
            </div>
          )}
          <p className="mt-1 text-[11px] text-[var(--mg-label3)]">по {q.messages_used} сообщениям переписки</p>
        </>
      )}
    </div>
  )
}

const CH_NAME: Record<string, string> = { whatsapp: 'WhatsApp', telegram: 'Telegram', max: 'MAX', avito: 'Авито', phone: 'Звонки', site: 'Сайт', email: 'Почта' }

// Пузыри переписки той же формы, что лента: входящие слева, наши справа.
function FeedSkeleton() {
  return (
    <div role="status" aria-label="Загружаю переписку" className="flex flex-col gap-2">
      <span className="self-center"><Bar w={80} h={9} /></span>
      {[['l', 62], ['l', 40], ['r', 55], ['l', 48], ['r', 34], ['l', 58]].map(([side, w], i) => (
        <div key={i} className={`rounded-[10px] border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-2.5 py-2 ${side === 'r' ? 'self-end' : 'self-start'}`} style={{ width: `${w}%` }}>
          <Bar w="90%" h={10} /><Bar w="55%" h={10} className="mt-1.5" />
        </div>
      ))}
    </div>
  )
}

// Правка шаблонов: свои — каждый, общие — владелец и РОП. {имя} и {менеджер} подставляются сами.
function TemplatesEditor({ init, onClose }: { init: { list: ReplyTemplate[]; canShared: boolean }; onClose: (list: ReplyTemplate[] | null) => void }) {
  const [list, setList] = useState(init.list)
  const [draft, setDraft] = useState('')
  const [shared, setShared] = useState(false)
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const call = (method: string, body?: object, q = '') => {
    setBusy(true); setErr(null)
    fetch(`/api/crm/templates${q}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? r.statusText); setList(j.templates); setDraft(''); setEditing(null) })
      .catch(e => setErr(errText(e))).finally(() => setBusy(false))
  }
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/30 p-4" onClick={() => onClose(list)}>
      <div role="dialog" aria-label="Шаблоны ответов" onClick={e => e.stopPropagation()} className="max-h-[80vh] w-full max-w-[560px] overflow-y-auto rounded-[16px] bg-[var(--mg-surface)] p-4 shadow-[var(--mg-shadowCard)]">
        <div className="mb-1 flex items-center"><h2 className="flex-1 text-[16px] font-semibold">Шаблоны ответов</h2><button onClick={() => onClose(list)} className="text-[13px] text-[var(--mg-label2)]">Готово</button></div>
        <p className="mb-3 text-[12px] text-[var(--mg-label3)]">{'{имя}'} — имя клиента (нет имени — обращение убирается), {'{менеджер}'} — ваше имя. Общие видит вся команда{init.canShared ? '' : ', правит РОП'}.</p>
        {err && <p className="mb-2 text-[12px] text-[var(--mg-red)]">{err}</p>}
        <ul className="divide-y divide-[var(--mg-separator)]">
          {list.map(t => {
            const can = t.mine || (t.shared && init.canShared)
            return (
              <li key={t.id} className="flex items-start gap-2 py-2 text-[13px]">
                {editing?.id === t.id
                  ? <textarea value={editing.text} onChange={e => setEditing({ id: t.id, text: e.target.value })} rows={2} className="min-w-0 flex-1 rounded-[8px] border border-[var(--mg-separator)] bg-transparent px-2 py-1" />
                  : <span className="min-w-0 flex-1">{t.text}</span>}
                <span className="shrink-0 text-[11px] text-[var(--mg-label3)]">{t.shared ? 'общий' : 'мой'}</span>
                {can && (editing?.id === t.id
                  ? <button disabled={busy} onClick={() => call('PATCH', editing)} className="shrink-0 text-[12px] text-[var(--mg-blue)]">Сохранить</button>
                  : <>
                      <button onClick={() => setEditing({ id: t.id, text: t.text })} className="shrink-0 text-[12px] text-[var(--mg-blue)]">Изменить</button>
                      <button disabled={busy} onClick={() => call('DELETE', undefined, `?id=${t.id}`)} className="shrink-0 text-[12px] text-[var(--mg-red)]">Удалить</button>
                    </>)}
              </li>
            )
          })}
        </ul>
        <div className="mt-3 flex flex-col gap-2 border-t border-[var(--mg-separator)] pt-3">
          <textarea value={draft} onChange={e => setDraft(e.target.value)} rows={2} placeholder="Новый шаблон, например: Здравствуйте, {имя}! Отправляю КП" className="rounded-[8px] border border-[var(--mg-separator)] bg-transparent px-2 py-1.5 text-[13px]" />
          <div className="flex items-center gap-3">
            {init.canShared && <label className="flex items-center gap-1.5 text-[12.5px] text-[var(--mg-label2)]"><input type="checkbox" checked={shared} onChange={e => setShared(e.target.checked)} />для всей команды</label>}
            <button disabled={busy || !draft.trim()} onClick={() => call('POST', { text: draft, shared })} className="ml-auto rounded-[8px] bg-[var(--mg-tint)] px-3 py-1.5 text-[13px] text-[var(--mg-onTint)] disabled:opacity-40">Добавить</button>
          </div>
        </div>
      </div>
    </div>
  )
}

