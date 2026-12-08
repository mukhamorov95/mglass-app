'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Kpi, PageHeader, Segmented, LoadFail, CARD, IconBoard, IconRub, IconX, IconFlag, IconAlert, IconSun, IconClock, IconPhone, IconInbox } from '@/components/mg'
import type { BoardColumn } from '@/lib/crm/pipelineBoard'

type Board = { columns: BoardColumn[]; me: { uuid: string; amoId: number | null }; seeAll?: boolean }
type Agenda = { rows: { dueAt: string; mine: boolean }[] }
type Speed = { episodes: number; replied: number; within: number; medianMin: number | null; missedCalls: number; missedNoCallback: number }
type SpeedRes = { days: number; mine: Speed; team: Speed; truncated: boolean }

const rub = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`
const mskDay = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' })
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null)
const mins = (m: number | null) => (m == null ? '—' : m < 60 ? `${m} мин` : `${Math.floor(m / 60)} ч ${m % 60} мин`)

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: 'no-store' })
  const j = await r.json()
  if (!r.ok) throw new Error(j.error ?? String(r.status))
  return j as T
}

export default function MeClient() {
  const [board, setBoard] = useState<Board | null>(null)
  const [agenda, setAgenda] = useState<Agenda | null>(null)
  const [speed, setSpeed] = useState<SpeedRes | null>(null)
  const [days, setDays] = useState<'1' | '7'>('7')
  const [err, setErr] = useState<string | null>(null)
  const [now] = useState(() => new Date())

  const load = useCallback(() => {
    getJson<Board>('/api/crm/pipeline').then(b => { setErr(null); setBoard(b) }).catch(e => setErr(`воронка — ${e.message}`))
    getJson<Agenda>('/api/crm/agenda').then(setAgenda).catch(e => setErr(`задачи — ${e.message}`))
  }, [])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    getJson<SpeedRes>(`/api/crm/me/speed?days=${days}`).then(setSpeed).catch(e => setErr(`скорость ответа — ${e.message}`))
  }, [days])

  const deals = useMemo(() => {
    if (!board) return null
    const { uuid, amoId } = board.me
    const isMine = (c: BoardColumn['cards'][number]) => c.origin === 'app'
      ? c.responsibleUuid === uuid || c.createdByUuid === uuid
      : amoId != null && c.responsibleId === amoId
    const month = mskDay(now).slice(0, 7)
    const inMonth = (c: BoardColumn['cards'][number]) => !!c.closedAt && mskDay(new Date(c.closedAt)).slice(0, 7) === month
    const mine = (kind: BoardColumn['kind']) => board.columns.filter(col => col.kind === kind).flatMap(col => col.cards).filter(isMine)
    const open = mine('open')
    const won = mine('won').filter(inMonth)
    const lost = mine('lost').filter(inMonth)
    const sum = (xs: typeof open) => xs.reduce((s, c) => s + (c.price ?? 0), 0)
    return {
      open: open.length, openSum: sum(open),
      won: won.length, wonSum: sum(won), lost: lost.length,
      noTask: open.filter(c => c.taskState === 'none').length,
      lateTask: open.filter(c => c.taskState === 'late').length,
      noAmo: amoId == null,
    }
  }, [board, now])

  const tasks = useMemo(() => {
    if (!agenda) return null
    const today = mskDay(now)
    const mine = agenda.rows.filter(r => r.mine)
    return {
      over: mine.filter(r => new Date(r.dueAt) < now).length,
      today: mine.filter(r => new Date(r.dueAt) >= now && mskDay(new Date(r.dueAt)) === today).length,
    }
  }, [agenda, now])

  const monthName = now.toLocaleDateString('ru-RU', { month: 'long', timeZone: 'Europe/Moscow' })
  const s = speed?.mine
  const t = speed?.team
  const myPct = s ? pct(s.within, s.replied) : null
  const teamPct = t ? pct(t.within, t.replied) : null
  const dots = '…'

  return (
    <div className="mx-auto max-w-[980px] px-4 py-5 md:px-6">
      <PageHeader title="Мои цифры" sub="Только ваши сделки, задачи и ответы клиентам. Сделки и задачи — из amo и приложения." />
      {err && <div className="mt-3"><LoadFail reason={err} onRetry={load} /></div>}
      {deals?.noAmo && <p className="mt-3 text-[12px] text-[var(--mg-label3)]">Вы не связаны с пользователем amo — сделки amo здесь не считаются, только сделки приложения.</p>}

      <h2 className="mb-2 mt-5 text-[13px] font-semibold text-[var(--mg-label2)]">Сделки</h2>
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
        <Link href="/crm/pipeline"><Kpi label="В работе" icon={<IconBoard s={13} />} tone="blue" value={deals ? deals.open : dots} sub={deals ? `бюджет ${rub(deals.openSum)}` : ' '} /></Link>
        <Link href="/crm/pipeline"><Kpi label="Продано за месяц" icon={<IconRub s={13} />} tone="green" value={deals ? deals.won : dots} sub={deals ? `${monthName} · бюджет ${rub(deals.wonSum)}` : ' '} /></Link>
        <Link href="/crm/pipeline"><Kpi label="Отказы за месяц" icon={<IconX s={13} />} tone="plain" value={deals ? deals.lost : dots} sub="закрыто без продажи" /></Link>
        <Link href="/crm/pipeline"><Kpi label="Без следующего шага" icon={<IconFlag s={13} />} tone={deals?.noTask ? 'orange' : 'plain'} value={deals ? deals.noTask : dots} sub={deals ? `и ${deals.lateTask} с просроченной задачей` : ' '} /></Link>
      </div>

      <h2 className="mb-2 mt-5 text-[13px] font-semibold text-[var(--mg-label2)]">Задачи</h2>
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
        <Link href="/crm/tasks"><Kpi label="Просрочено" icon={<IconAlert s={13} />} tone={tasks?.over ? 'red' : 'plain'} value={tasks ? tasks.over : dots} sub="закрыть или перенести" /></Link>
        <Link href="/crm/tasks"><Kpi label="На сегодня" icon={<IconSun s={13} />} tone="orange" value={tasks ? tasks.today : dots} sub="ещё впереди" /></Link>
      </div>

      <div className="mb-2 mt-5 flex items-center gap-3">
        <h2 className="flex-1 text-[13px] font-semibold text-[var(--mg-label2)]">Ответы клиентам</h2>
        <Segmented value={days} onChange={setDays} items={[{ id: '1', label: 'Сегодня' }, { id: '7', label: '7 дней' }]} />
      </div>
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
        <Kpi label="Ответил за 15 мин" icon={<IconClock s={13} />} tone={myPct == null ? 'plain' : myPct >= 80 ? 'green' : myPct >= 50 ? 'orange' : 'red'}
          value={s ? (myPct == null ? '—' : `${myPct} %`) : dots}
          sub={s ? `${s.within} из ${s.replied} ответов · команда ${teamPct == null ? '—' : `${teamPct} %`}` : ' '} />
        <Kpi label="Обычно отвечаю за" icon={<IconInbox s={13} />} tone="plain" value={s ? mins(s.medianMin) : dots}
          sub={t ? `медиана · у команды ${mins(t.medianMin)}` : ' '} />
        <Link href="/crm/inbox"><Kpi label="Без ответа" icon={<IconAlert s={13} />} tone={s && s.episodes - s.replied ? 'red' : 'plain'} value={s ? s.episodes - s.replied : dots}
          sub={s ? `из ${s.episodes} обращений` : ' '} /></Link>
        <Link href="/crm/inbox"><Kpi label="Пропущенные без перезвона" icon={<IconPhone s={13} />} tone={s?.missedNoCallback ? 'red' : 'plain'} value={s ? s.missedNoCallback : dots}
          sub={s ? `из ${s.missedCalls} пропущенных` : ' '} /></Link>
      </div>

      <div className={`${CARD} mt-5 px-4 py-3 text-[12px] leading-relaxed text-[var(--mg-label2)]`}>
        Время — в рабочих минутах (будни 9–18 по Москве). Ответ — сообщение из Wazzup или Авито, исходящий или принятый звонок.
        Ответы с личного телефона и из личных мессенджеров сюда не попадают — отвечайте клиентам из рабочих каналов, чтобы они засчитывались.
        {speed?.truncated && ' Обращений больше 1000 — цифры за период неполные.'}
      </div>
    </div>
  )
}
