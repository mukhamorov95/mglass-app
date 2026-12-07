'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import DealTasks from '@/app/deal/[id]/DealTasks'
import CallButton from '@/app/crm/CallButton'
import { fmtDue, quickDue } from '@/lib/crm/dealTasks'
import { waHref } from '@/lib/b2c/phoneKey'
import type { TodayItem, TodayLists } from '@/lib/crm/today'

type Waiting = { contact_id: number; name: string | null; state: string; waiting_since: string | null; last_text: string | null }
type Data = TodayLists & { waiting: Waiting[] | null; seeAll: boolean; mine: boolean; openDeals: number; at: string }

const RUB = new Intl.NumberFormat('ru-RU')

// Один список вместо обхода воронки: кому ответить, что просрочено, что на сегодня,
// какие сделки остались без следующего шага. Каждое дело закрывается прямо здесь.
export default function TodayClient() {
  const [data, setData] = useState<Data | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [mine, setMine] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())

  const load = useCallback(() =>
    fetch(`/api/crm/today${mine ? '?scope=mine' : ''}`, { cache: 'no-store' })
      .then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? `Ошибка ${r.status}`); return j as Data })
      .then(d => { setData(d); setErr(null); setNow(Date.now()) }, e => setErr((e as Error).message)), [mine])
  useEffect(() => { load() }, [load])

  const move = async (taskId: number, at: string) => {
    const r = await fetch(`/api/crm/tasks/${taskId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ due_at: at }) })
    if (!r.ok) { const j = await r.json().catch(() => ({})); setErr(j.error ?? `Не перенеслось: ошибка ${r.status}`); return }
    await load()
  }

  const day = new Date(now).toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' })
  const total = data ? data.late.length + data.today.length + data.noStep.length + (data.waiting?.length ?? 0) : 0

  return (
    <div className="mx-auto max-w-[920px] px-4 py-6 text-[#111110]">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold">Сегодня</h1>
          <p className="text-[13px] text-[#9a9a95]">{day} · сделки приложения{data ? ` · открытых ${data.openDeals}` : ''}</p>
        </div>
        <div className="flex items-center gap-2">
          {data?.seeAll && (
            <div className="flex rounded-lg border border-[#e4e4e0] p-0.5 text-[13px]">
              {[{ v: false, l: 'Все' }, { v: true, l: 'Мои' }].map(o => (
                <button key={o.l} onClick={() => setMine(o.v)}
                  className={`rounded-md px-3 py-1 ${mine === o.v ? 'bg-[#111110] text-white' : 'text-[#6b6b66]'}`}>{o.l}</button>
              ))}
            </div>
          )}
          <button onClick={() => load()} className="rounded-lg border border-[#e4e4e0] px-3 py-1.5 text-[13px] text-[#6b6b66]">Обновить</button>
        </div>
      </div>

      {err && <p className="mb-3 rounded-lg border border-[#f0c9c4] bg-[#fdf0ee] px-3 py-2 text-[13px] text-[#a3322a]">{err}</p>}
      {!data && !err && <p className="text-[13px] text-[#9a9a95]">Загружаю…</p>}

      {data && (
        <>
          <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Count label="Ждут ответа" n={data.waiting?.length ?? null} red />
            <Count label="Просрочено" n={data.late.length} red />
            <Count label="На сегодня" n={data.today.length} />
            <Count label="Без следующего шага" n={data.noStep.length} red />
          </div>

          {total === 0 && (
            <p className="rounded-lg border border-[#e4e4e0] bg-[#fafaf8] px-4 py-6 text-center text-[14px] text-[#6b6b66]">
              На сегодня всё сделано: ответить некому, просроченных дел нет, у каждой сделки есть следующий шаг.
            </p>
          )}

          {data.waiting && data.waiting.length > 0 && (
            <Section title="Ждут ответа" hint="клиенты из «Входящих»: пропущенный звонок или сообщение без ответа">
              {data.waiting.slice(0, 15).map(w => (
                <Link key={w.contact_id} href={`/crm/inbox?c=${w.contact_id}`}
                  className="flex items-center gap-3 border-t border-[#f0f0ec] px-3 py-2 first:border-t-0 hover:bg-[#fafaf8]">
                  <span className={`shrink-0 rounded px-1.5 text-[11px] leading-5 ${w.state === 'missed' ? 'bg-[#fdf0ee] text-[#a3322a]' : 'bg-[#fdf6e7] text-[#8a5a00]'}`}>
                    {w.state === 'missed' ? 'пропущенный' : 'ждёт'}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[14px]">
                    <span className="font-medium">{w.name || 'Без имени'}</span>
                    {w.last_text && <span className="text-[#9a9a95]"> · {w.last_text}</span>}
                  </span>
                  {w.waiting_since && <span className="shrink-0 text-[12px] text-[#9a9a95]">с {fmtDue(w.waiting_since, now)}</span>}
                </Link>
              ))}
              {data.waiting.length > 15 && (
                <Link href="/crm/inbox" className="block border-t border-[#f0f0ec] px-3 py-2 text-[13px] text-[#6b6b66]">Ещё {data.waiting.length - 15} во «Входящих» →</Link>
              )}
            </Section>
          )}

          {[
            { key: 'late', title: 'Просрочено', hint: 'срок прошёл — сделать или перенести', items: data.late },
            { key: 'today', title: 'На сегодня', hint: 'по времени', items: data.today },
            { key: 'noStep', title: 'Без следующего шага', hint: 'сделка «заснёт» — запланируйте, что дальше', items: data.noStep },
          ].filter(s => s.items.length > 0).map(s => (
            <Section key={s.key} title={s.title} hint={s.hint}>
              {s.items.map(it => {
                const id = `${s.key}:${it.task?.id ?? it.deal.id}`
                return (
                  <Row key={id} it={it} now={now} late={s.key === 'late'} expanded={open === id}
                    onToggle={() => setOpen(open === id ? null : id)} onMove={move} onChanged={() => { setOpen(null); load() }} />
                )
              })}
            </Section>
          ))}
        </>
      )}
    </div>
  )
}

function Count({ label, n, red }: { label: string; n: number | null; red?: boolean }) {
  return (
    <div className="rounded-lg bg-[#f5f5f3] px-3 py-2">
      <p className="text-[12px] text-[#6b6b66]">{label}</p>
      <p className={`text-[22px] font-semibold ${red && n ? 'text-[#a3322a]' : ''}`}>{n == null ? '—' : n}</p>
    </div>
  )
}

function Section({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="mb-5">
      <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-[#9a9a95]">{title} <span className="font-normal normal-case tracking-normal">· {hint}</span></p>
      <div className="rounded-lg border border-[#e4e4e0] bg-white">{children}</div>
    </section>
  )
}

function Row({ it, now, late, expanded, onToggle, onMove, onChanged }: {
  it: TodayItem; now: number; late: boolean; expanded: boolean
  onToggle: () => void; onMove: (taskId: number, at: string) => void; onChanged: () => void
}) {
  const { deal, task } = it
  return (
    <div className="border-t border-[#f0f0ec] first:border-t-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px]">
            {task && <span className="font-medium">{task.title} · </span>}
            <Link href={`/deal/${deal.id}`} className="hover:underline">{deal.client_name}</Link>
            {deal.title && deal.title !== deal.client_name && <span className="text-[#9a9a95]"> · {deal.title}</span>}
          </p>
          <p className="text-[12px] text-[#6b6b66]">
            {task ? <span className={late ? 'text-[#a3322a]' : ''}>{late ? 'просрочено · ' : ''}{fmtDue(task.due_at, now)}</span>
              : <span>не трогали с {fmtDue(deal.updated_at, now)}</span>}
            {deal.stage && <> · {deal.stage}</>}
            {deal.price ? <> · {RUB.format(deal.price)} ₽</> : null}
            {deal.manager && <> · {deal.manager}</>}
          </p>
        </div>
        <CallButton dealId={deal.id} phone={deal.phone} compact />
        {deal.phone && waHref(deal.phone) && (
          <a href={waHref(deal.phone)!} target="_blank" rel="noopener noreferrer"
            className="rounded-lg border border-[#e4e4e0] px-2.5 py-1 text-[13px] text-[#6b6b66] hover:border-[#2f8f5b] hover:text-[#2f8f5b]">WhatsApp</a>
        )}
        {task && (
          <select value="" onChange={e => { if (e.target.value) onMove(task.id, e.target.value) }}
            className="h-8 rounded-lg border border-[#e4e4e0] bg-white px-2 text-[13px]">
            <option value="">Перенести…</option>
            {quickDue(now).map(q => <option key={q.label} value={q.at}>{q.label}</option>)}
          </select>
        )}
        <button onClick={onToggle} className={`rounded-lg px-3 py-1.5 text-[13px] font-semibold ${expanded ? 'border border-[#e4e4e0] text-[#6b6b66]' : 'bg-[#111110] text-white'}`}>
          {expanded ? 'Свернуть' : task ? 'Выполнено' : 'Запланировать'}
        </button>
      </div>
      {expanded && (
        <div className="border-t border-[#f0f0ec] bg-[#fafaf8] px-3 py-3">
          <DealTasks dealId={deal.id} closed={false} onChanged={onChanged} startMode={task ? 'done' : 'plan'} />
        </div>
      )}
    </div>
  )
}
