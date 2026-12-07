'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { CHANNEL_LABEL, waitLabel, waitLevel, type InboxRow, type WaitLevel } from '@/lib/crm/inbox'

// «Входящие» новой CRM: все обращения клиентов в одном списке (WhatsApp, Telegram,
// Max, Авито, звонки, сайт). Сверху — кто ждёт ответа дольше всех; таймер от первого
// неотвеченного сообщения. Справа — вся история клиента по всем каналам.

type Activity = {
  id: number
  kind: string
  channel: string | null
  direction: 'in' | 'out' | null
  author_kind: string
  author_name: string | null
  text: string | null
  meta: Record<string, unknown> | null
  occurred_at: string
}
type Card = {
  contact: { id: number; name: string | null; segment: string; note: string | null }
  channels: { kind: string; value: string; label: string | null }[]
  activities: Activity[]
}

const LEVEL_STYLE: Record<WaitLevel, string> = {
  none: '',
  ok: 'bg-[#f0f0ec] text-[#6b6b66]',
  warn: 'bg-amber-100 text-amber-800',
  late: 'bg-red-100 text-red-700',
}

const fmtTime = (s: string | null) => {
  if (!s) return ''
  const d = new Date(s)
  const today = new Date().toDateString() === d.toDateString()
  return today
    ? d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })
}

function preview(r: InboxRow): string {
  if (r.last_kind === 'call') return r.last_direction === 'in' ? '📞 Входящий звонок' : '📞 Исходящий звонок'
  const who = r.last_direction === 'out' ? (r.last_author_kind === 'bot' ? 'Бот: ' : 'Вы: ') : ''
  return who + (r.last_text ?? '').replace(/\s+/g, ' ').trim()
}

function ActivityBubble({ a }: { a: Activity }) {
  const out = a.direction === 'out'
  const ch = a.channel ? CHANNEL_LABEL[a.channel] ?? a.channel : ''
  const time = new Date(a.occurred_at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  if (a.kind === 'call') {
    const m = a.meta ?? {}
    const talk = Number(m.talk_sec ?? 0)
    const answered = m.answered !== false
    return (
      <div className="flex justify-center my-2">
        <div className={`text-[12px] px-3 py-1.5 rounded-full ${answered ? 'bg-[#f0f0ec] text-[#6b6b66]' : 'bg-red-50 text-red-700'}`}>
          📞 {out ? 'Исходящий' : 'Входящий'} · {answered ? `${Math.floor(talk / 60)}:${String(talk % 60).padStart(2, '0')}` : 'не отвечен'} · {time}
        </div>
      </div>
    )
  }
  return (
    <div className={`flex ${out ? 'justify-end' : 'justify-start'} my-1.5`}>
      <div className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-[13px] whitespace-pre-wrap break-words ${
        out ? (a.author_kind === 'bot' ? 'bg-violet-50 text-[#111110]' : 'bg-[#111110] text-white') : 'bg-white border border-[#e4e4e0] text-[#111110]'}`}>
        {a.text || <span className="opacity-60">[вложение]</span>}
        <div className={`text-[10px] mt-1 ${out && a.author_kind !== 'bot' ? 'text-white/60' : 'text-[#9a9a95]'}`}>
          {ch}{a.author_name ? ` · ${a.author_name}` : a.author_kind === 'bot' ? ' · бот' : ''} · {time}
        </div>
      </div>
    </div>
  )
}

export default function InboxPage() {
  const [rows, setRows] = useState<InboxRow[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [onlyWaiting, setOnlyWaiting] = useState(false)
  const [q, setQ] = useState('')
  const [selected, setSelected] = useState<number | null>(null)
  const [loadedCard, setCard] = useState<Card | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const feedEnd = useRef<HTMLDivElement>(null)

  const loadList = useCallback(async () => {
    try {
      const r = await fetch(`/api/crm/inbox${onlyWaiting ? '?waiting=1' : ''}`, { cache: 'no-store' })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error ?? r.statusText)
      setRows(j.rows ?? [])
      setErr('')
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
      setNow(Date.now())
    }
  }, [onlyWaiting])

  const loadCard = useCallback(async (id: number) => {
    const r = await fetch(`/api/crm/contacts/${id}/activities`, { cache: 'no-store' })
    if (r.ok) setCard(await r.json())
  }, [])

  useEffect(() => {
    const first = setTimeout(loadList, 0)
    const t = setInterval(loadList, 15000)
    return () => { clearTimeout(first); clearInterval(t) }
  }, [loadList])

  useEffect(() => {
    if (selected == null) return
    const first = setTimeout(() => loadCard(selected), 0)
    const t = setInterval(() => loadCard(selected), 15000)
    return () => { clearTimeout(first); clearInterval(t) }
  }, [selected, loadCard])

  useEffect(() => { feedEnd.current?.scrollIntoView({ block: 'end' }) }, [loadedCard?.activities.length])

  const card = loadedCard && loadedCard.contact.id === selected ? loadedCard : null

  const needle = q.trim().toLowerCase()
  const shown = needle
    ? rows.filter(r => (r.name ?? '').toLowerCase().includes(needle) || (r.last_text ?? '').toLowerCase().includes(needle))
    : rows
  const waitingCount = rows.filter(r => r.waiting_since).length

  return (
    <div className="h-screen flex flex-col bg-[#f5f5f3]">
      <div className="bg-white border-b border-[#e4e4e0] px-4 py-3 flex items-center gap-3 flex-wrap">
        <Link href="/crm" className="text-[13px] text-[#9a9a95] no-underline">← CRM</Link>
        <h1 className="text-[18px] font-bold text-[#111110] tracking-tight">Входящие</h1>
        <span className="text-[12px] text-[#6b6b66]">ждут ответа: <b className={waitingCount ? 'text-red-700' : ''}>{waitingCount}</b></span>
        <div className="ml-auto flex items-center gap-2">
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Поиск"
            className="border border-[#e4e4e0] rounded-lg px-3 py-1.5 text-[13px] bg-white w-40 outline-none focus:border-[#111110]" />
          <button onClick={() => setOnlyWaiting(v => !v)}
            className={`text-[12px] rounded-full border px-3 py-1.5 ${onlyWaiting ? 'bg-[#111110] text-white border-[#111110]' : 'bg-white text-[#6b6b66] border-[#e4e4e0]'}`}>
            Только ждущие
          </button>
        </div>
      </div>

      <div className="flex-1 flex min-h-0">
        {/* Список */}
        <div className={`${selected != null ? 'hidden md:block' : 'block'} w-full md:w-[380px] md:border-r border-[#e4e4e0] overflow-y-auto bg-white`}>
          {loading && <div className="p-6 text-[13px] text-[#9a9a95]">Загрузка…</div>}
          {err && <div className="p-4 text-[13px] text-red-700">Ошибка: {err}</div>}
          {!loading && !err && shown.length === 0 && <div className="p-6 text-[13px] text-[#9a9a95]">Пусто</div>}
          {shown.map(r => {
            const lvl = waitLevel(r.waiting_since, now)
            return (
              <button key={r.id} onClick={() => setSelected(r.id)}
                className={`w-full text-left px-4 py-3 border-b border-[#f0f0ec] hover:bg-[#fafaf8] ${selected === r.id ? 'bg-[#f5f5f3]' : ''}`}>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[14px] text-[#111110] truncate">{r.name || 'Без имени'}</span>
                  {r.last_channel && <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#f0f0ec] text-[#6b6b66] shrink-0">{CHANNEL_LABEL[r.last_channel] ?? r.last_channel}</span>}
                  <span className="ml-auto text-[11px] text-[#9a9a95] shrink-0">{fmtTime(r.last_at)}</span>
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-[12.5px] text-[#6b6b66] truncate flex-1">{preview(r)}</span>
                  {lvl !== 'none' && (
                    <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${LEVEL_STYLE[lvl]}`}>
                      {r.unanswered > 1 ? `${r.unanswered} · ` : ''}{waitLabel(r.waiting_since, now)}
                    </span>
                  )}
                </div>
              </button>
            )
          })}
        </div>

        {/* Карточка */}
        <div className={`${selected != null ? 'flex' : 'hidden md:flex'} flex-1 flex-col min-w-0`}>
          {!card && <div className="m-auto text-[13px] text-[#9a9a95]">{selected != null ? 'Загрузка…' : 'Выберите клиента слева'}</div>}
          {card && (
            <>
              <div className="bg-white border-b border-[#e4e4e0] px-4 py-3">
                <div className="flex items-center gap-2">
                  <button onClick={() => setSelected(null)} className="md:hidden text-[13px] text-[#9a9a95] mr-1">←</button>
                  <span className="font-bold text-[16px] text-[#111110]">{card.contact.name || 'Без имени'}</span>
                </div>
                <div className="flex gap-1.5 flex-wrap mt-1.5">
                  {card.channels.map(c => (
                    <span key={`${c.kind}:${c.value}`} className="text-[11px] px-2 py-0.5 rounded-full bg-[#f0f0ec] text-[#6b6b66]">
                      {CHANNEL_LABEL[c.kind] ?? c.kind}: {c.label || c.value}
                    </span>
                  ))}
                </div>
              </div>
              <div className="flex-1 overflow-y-auto px-4 py-3">
                {card.activities.map(a => <ActivityBubble key={a.id} a={a} />)}
                <div ref={feedEnd} />
              </div>
              <div className="bg-white border-t border-[#e4e4e0] px-4 py-2.5 text-[12px] text-[#9a9a95]">
                Ответ прямо отсюда — следующим шагом. Пока отвечайте в привычном канале, сообщение появится здесь само.
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
