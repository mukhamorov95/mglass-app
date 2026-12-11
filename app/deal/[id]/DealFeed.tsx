'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FeedActivity, FeedEntry, FeedStage } from '@/lib/crm/dealFeed'
import { Bar, LoadFail } from '@/app/crm/CrmUi'
import { loadJson } from '@/lib/toast'

// CRM 10.4: вся история клиента в карточке сделки — звонки, переписка, смены этапа.
// Раньше за этим надо было идти во «Входящие» или в amo.

type Data = {
  contactId: number | null; matchedBy: 'contact' | 'phone' | null
  viewerId: string; sender: string | null; canReply: boolean; channels: string[]
  entries: FeedEntry[]; counts: { calls: number; missed: number; messages: number }; truncated: boolean
}

const MSK = 'Europe/Moscow'
const SHOW = 30
const CH: Record<string, string> = { whatsapp: 'WhatsApp', telegram: 'Telegram', max: 'MAX', avito: 'Авито', phone: 'Звонок', site: 'Сайт', email: 'Почта' }

const fmtSec = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`
const fmtAt = (s: string) => new Date(s).toLocaleString('ru-RU', { timeZone: MSK, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

function callText(direction: string | null, meta: Record<string, unknown> | null) {
  const talk = Number(meta?.talk_sec ?? 0)
  if (direction === 'in') return talk > 0 ? `Входящий звонок · ${fmtSec(talk)}` : 'Пропущенный звонок'
  return talk > 0 ? `Исходящий звонок · ${fmtSec(talk)}` : 'Исходящий, не дозвонились'
}

// Откуда клиент писал последним — туда и отвечать (предпочитаемая связь).
function lastInbound(entries: FeedEntry[]): string | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]
    if (e.type === 'activity' && e.item.direction === 'in' && e.item.kind !== 'call' && e.item.channel && ['whatsapp', 'telegram', 'max', 'avito'].includes(e.item.channel)) return e.item.channel
  }
  return null
}

export type FeedNote = { id: number; text: string; author_name: string | null; created_at: string }
type Row = FeedEntry | { type: 'note'; key: string; at: string; item: FeedNote }

// В CRM (fill) лента занимает всю середину карточки, как чат в amo: заметки менеджера идут в ней же,
// новые снизу, при открытии — прокрутка к последнему.
export default function DealFeed({ dealId, reloadKey, notes, fill, onContact }: {
  dealId: number; reloadKey?: string; notes?: FeedNote[]; fill?: boolean; onContact?: (id: number | null, lastChannel: string | null, canReply: boolean, channels: string[], sender: string | null, viewerId: string) => void
}) {
  const [data, setData] = useState<Data | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [all, setAll] = useState(false)

  const load = useCallback(() =>
    loadJson<Data>(`/api/crm/deals/${dealId}/feed`, { cache: 'no-store' })
      .then(r => { if (r.error !== null) { setErr(r.error); return } setData(r.data); setErr(null); onContact?.(r.data.contactId, lastInbound(r.data.entries), r.data.canReply, r.data.channels, r.data.sender, r.data.viewerId) }), [dealId, onContact])
  useEffect(() => { load() }, [load, reloadKey])
  const rows = useMemo<Row[]>(() => {
    const extra: Row[] = (notes ?? []).map(n => ({ type: 'note' as const, key: `n${n.id}`, at: n.created_at, item: n }))
    return [...(data?.entries ?? []), ...extra].sort((x, y) => Date.parse(x.at) - Date.parse(y.at))
  }, [data, notes])
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (fill && box.current) box.current.scrollTop = box.current.scrollHeight }, [fill, rows.length])

  const head = (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <p className="text-[12px] font-semibold uppercase tracking-wider text-[var(--mg-label3)]">
        История клиента
        {data && <span className="font-normal normal-case tracking-normal"> · звонков {data.counts.calls}{data.counts.missed ? ` (пропущено ${data.counts.missed})` : ''} · сообщений {data.counts.messages}</span>}
      </p>
      <div className="flex items-center gap-3 text-[12px]">
        {data?.contactId && <Link href={`/crm/inbox?c=${data.contactId}`} className="text-[var(--mg-label2)] hover:underline">Во «Входящих» →</Link>}
        <button onClick={() => load()} className="text-[var(--mg-label2)] hover:underline">Обновить</button>
      </div>
    </div>
  )

  if (err) return <div className="space-y-2">{head}<LoadFail title="История не загрузилась" reason={err} onRetry={() => { setErr(null); load() }} /></div>
  if (!data) return <div className="space-y-2">{head}<div role="status" aria-label="Загружаю" className="space-y-2 py-1">{[70, 50, 62].map((w, i) => <Bar key={i} w={`${w}%`} h={11} />)}</div></div>

  const shown = all ? rows : rows.slice(-SHOW)
  const hidden = rows.length - shown.length
  return (
    <div className={fill ? 'flex h-full min-h-0 flex-col gap-2' : 'space-y-2'}>
      {head}
      {!data.contactId && !data.counts.messages && !data.counts.calls && (
        <p className="text-[13px] text-[var(--mg-label3)]">Клиент не найден среди звонков и переписки по этому телефону — звонков и сообщений пока не было.</p>
      )}
      {data.matchedBy === 'phone' && <p className="text-[11.5px] text-[var(--mg-label3)]">Клиент найден по номеру телефона.</p>}
      {rows.length === 0 && data.contactId && <p className="text-[13px] text-[var(--mg-label3)]">Пока пусто.</p>}
      {hidden > 0 && (
        <button onClick={() => setAll(true)} className="w-full rounded-lg border border-[var(--mg-separator)] py-1.5 text-[12.5px] text-[var(--mg-label2)] hover:border-[var(--mg-label3)]">
          Показать раньше — ещё {hidden}
        </button>
      )}
      {all && data.truncated && <p className="text-center text-[11.5px] text-[var(--mg-label3)]">Показаны последние 200 событий; всё — во «Входящих».</p>}
      {shown.length > 0 && (
        <div ref={box} className={`${fill ? 'min-h-0 flex-1' : 'max-h-[520px]'} overflow-y-auto rounded-lg bg-[var(--mg-fill2)] px-3 py-2`}>
          {shown.map(e => e.type === 'stage' ? <StageRow key={e.key} s={e.item} /> : e.type === 'note' ? <NoteRow key={e.key} n={e.item} /> : <ActivityRow key={e.key} a={e.item} />)}
        </div>
      )}
    </div>
  )
}

function Pill({ children, red }: { children: React.ReactNode; red?: boolean }) {
  return (
    <div className="my-1.5 flex justify-center">
      <span className={`rounded-full px-3 py-1 text-[12px] ${red ? 'bg-[var(--mg-redBg)] text-[var(--mg-red)]' : 'bg-[var(--mg-fill2)] text-[var(--mg-label2)]'}`}>{children}</span>
    </div>
  )
}

// Примечание менеджера — внутри ленты, отдельным цветом: клиент его не видит.
function NoteRow({ n }: { n: FeedNote }) {
  return (
    <div className="my-1.5 flex justify-center">
      <div className="w-[92%] rounded-xl border border-[var(--mg-orangeBg)] bg-[var(--mg-orangeBg)] px-3 py-2 text-[13px]">
        <div className="mb-0.5 text-[11px] font-medium text-[var(--mg-orange)]">Примечание{n.author_name ? ` · ${n.author_name}` : ''}</div>
        <div className="whitespace-pre-wrap break-words">{n.text}</div>
        <div className="mt-0.5 text-right text-[10px] text-[var(--mg-label3)]">{fmtAt(n.created_at)}</div>
      </div>
    </div>
  )
}

function StageRow({ s }: { s: FeedStage }) {
  return <Pill>Этап: {s.from_stage ? `${s.from_stage} → ` : ''}{s.to_stage}{s.by_name ? ` · ${s.by_name}` : ''} · {fmtAt(s.at)}</Pill>
}

function ActivityRow({ a }: { a: FeedActivity }) {
  if (a.kind === 'system') return <Pill>{a.text}{a.author_name ? ` · ${a.author_name}` : ''} · {fmtAt(a.occurred_at)}</Pill>
  if (a.kind === 'call') {
    const missed = a.direction === 'in' && Number(a.meta?.talk_sec ?? 0) === 0
    const who = a.direction === 'out' && a.author_name ? ` · ${a.author_name}` : ''
    return <Pill red={missed}>{callText(a.direction, a.meta)}{who} · {fmtAt(a.occurred_at)}</Pill>
  }
  const out = a.direction === 'out'
  const who = out ? (a.author_kind === 'bot' ? 'Бот' : a.author_name ?? 'Менеджер') : null
  const files = (a.attachments ?? []).filter(x => x.uri)
  return (
    <div className={`my-1.5 flex ${out ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-[13.5px] leading-snug ${out ? (a.author_kind === 'bot' ? 'bg-[var(--mg-blueBg)]' : 'bg-[var(--mg-greenBg)]') : 'bg-[var(--mg-surface)]'}`}>
        {who && <div className="mb-0.5 text-[11px] font-medium text-[var(--mg-label2)]">{who}</div>}
        {a.text && <div className="whitespace-pre-wrap break-words">{a.text}</div>}
        {!a.text && !files.length && <div className="text-[12.5px] italic text-[var(--mg-label3)]">{out ? 'Текст не сохранён — ответ до 13.10' : 'Без текста'}</div>}
        {files.map((f, i) => {
          const k = f.kind ?? f.type ?? ''
          // eslint-disable-next-line @next/next/no-img-element
          if (k === 'image') return <a key={i} href={f.uri} target="_blank" rel="noreferrer"><img src={f.uri} alt="" className="mt-1 max-h-48 rounded-[8px]" /></a>
          if (k === 'audio') return <audio key={i} controls preload="none" src={f.uri} className="mt-1 h-9 w-56" />
          return <a key={i} href={f.uri} target="_blank" rel="noreferrer" className="mt-1 block text-[12.5px] underline">{k === 'video' ? 'Видео' : 'Файл'} ↗</a>
        })}
        <div className="mt-0.5 text-right text-[10px] text-[var(--mg-label3)]">{a.channel && CH[a.channel] ? `${CH[a.channel]} · ` : ''}{fmtAt(a.occurred_at)}</div>
      </div>
    </div>
  )
}
