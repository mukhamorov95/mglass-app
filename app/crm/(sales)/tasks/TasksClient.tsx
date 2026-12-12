'use client'

import { OriginFilter, type Origin } from '../OriginFilter'
import { useCrmRefresh } from '@/lib/crm/useCrmRefresh'

import { useRef, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Tile, PageHeader, Segmented, Skeleton, LoadFail, Empty, Avatar, CARD, IconAlert, IconSun, IconCal, IconList, IconPhone, IconSearch, IconOpen } from '@/components/mg'
import type { AgendaTask } from '@/app/api/crm/agenda/route'

type Row = AgendaTask & { mine: boolean }
type Bucket = 'over' | 'today' | 'tomorrow' | 'later'
const BUCKET_LABEL: Record<Bucket, string> = { over: 'Просрочено', today: 'Сегодня', tomorrow: 'Завтра', later: 'Позже' }
const KIND_LABEL: Record<string, string> = { call: 'Звонок', meeting: 'Встреча', message: 'Написать', measure: 'Замер', other: 'Дело' }

// День по Москве: задачи ставят и закрывают в московском рабочем дне.
const mskDay = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' })
function bucketOf(iso: string, now: Date): Bucket {
  const d = new Date(iso)
  if (d < now) return 'over'
  const today = mskDay(now)
  const tomorrow = mskDay(new Date(now.getTime() + 86_400_000))
  const day = mskDay(d)
  return day === today ? 'today' : day === tomorrow ? 'tomorrow' : 'later'
}
function when(iso: string, b: Bucket, now: Date) {
  const d = new Date(iso)
  const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' })
  if (b === 'today' || b === 'tomorrow') return time
  const date = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: 'Europe/Moscow' })
  if (b === 'over') {
    const days = Math.floor((now.getTime() - d.getTime()) / 86_400_000)
    return days >= 1 ? `${date} · ${days} дн.` : time
  }
  return date
}

export default function TasksClient() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [seeAll, setSeeAll] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [at, setAt] = useState<string | null>(null)
  const [filter, setFilter] = useState<Bucket | 'all'>('today')
  const [who, setWho] = useState<'mine' | 'all'>('all')
  const [q, setQ] = useState('')
  const [now, setNow] = useState(() => new Date())

  const [origin, setOrigin] = useState<Origin>('all')
  const request = useRef(0)
  const load = useCallback((fresh = false) => {
    const seq = ++request.current
    return fetch(`/api/crm/agenda${fresh ? '?fresh=1' : ''}`, { cache: 'no-store' })
      .then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? r.status); return j })
      .then(j => { if (seq !== request.current) return; setErr(null); setRows(j.rows); setSeeAll(j.seeAll); setAt(j.fetchedAt); setNow(new Date()) })
      .catch(() => { if (seq === request.current) setErr('Не удалось обновить задачи. Проверьте соединение.') })
  }, [])
  useEffect(() => { load() }, [load])

  useCrmRefresh(load)
  const scoped = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (rows ?? [])
      .filter(r => origin === 'all' || r.origin === origin)
      .filter(r => who === 'all' || r.mine)
      .filter(r => !s || `${r.text} ${r.dealName ?? ''} ${r.who ?? ''}`.toLowerCase().includes(s))
      .map(r => ({ ...r, bucket: bucketOf(r.dueAt, now) }))
  }, [rows, who, q, now, origin])
  const count = (b: Bucket) => scoped.filter(r => r.bucket === b).length
  const shown = filter === 'all' ? scoped : scoped.filter(r => r.bucket === filter)
  const groups = (['over', 'today', 'tomorrow', 'later'] as Bucket[])
    .map(b => ({ b, items: shown.filter(r => r.bucket === b) }))
    .filter(g => g.items.length)

  return (
    <div className="mx-auto max-w-[980px] px-4 py-5 md:px-6">
      <PageHeader title="Задачи"
        sub={`Открытые задачи из amo и сделок приложения${at ? ` · задачи amo — снимок на ${new Date(at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' })}` : ''}`}
        right={seeAll ? <Segmented value={who} onChange={setWho} items={[{ id: 'all', label: 'Все' }, { id: 'mine', label: 'Мои' }]} /> : undefined} />

      <div className="mt-4 grid grid-cols-2 gap-2.5 md:grid-cols-4">
        <Tile label="Просрочено" tone="red" icon={<IconAlert s={16} />} count={rows ? count('over') : '…'} active={filter === 'over'} onClick={() => setFilter('over')} />
        <Tile label="Сегодня" tone="orange" icon={<IconSun s={16} />} count={rows ? count('today') : '…'} active={filter === 'today'} onClick={() => setFilter('today')} />
        <Tile label="Завтра" tone="blue" icon={<IconCal s={16} />} count={rows ? count('tomorrow') : '…'} active={filter === 'tomorrow'} onClick={() => setFilter('tomorrow')} />
        <Tile label="Все" tone="plain" icon={<IconList s={16} />} count={rows ? scoped.length : '…'} active={filter === 'all'} onClick={() => setFilter('all')} />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
      <OriginFilter value={origin} onChange={setOrigin} />
      <label className="min-w-[180px] flex-1 flex h-9 items-center gap-2 rounded-[10px] bg-[var(--mg-fill2)] px-3 text-[var(--mg-label3)]">
        <IconSearch s={15} />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Задача, сделка или менеджер"
          className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--mg-label)] outline-none placeholder:text-[var(--mg-label3)]" />
      </label>
      </div>

      <div className="mt-4">
        {err && <LoadFail reason={err} onRetry={() => load(true)} />}
        {!rows && !err && <div className={`${CARD} space-y-3 p-4`}>{[0, 1, 2, 3, 4].map(i => <Skeleton key={i} h={14} w={`${90 - i * 9}%`} />)}<p className="text-[12px] text-[var(--mg-label3)]">Загружаю задачи из amo — до 20 секунд</p></div>}
        {rows && !groups.length && <Empty title={filter === 'over' ? 'Просроченных задач нет' : 'Задач нет'} sub={q ? 'Попробуйте другой запрос' : undefined} />}
        {groups.map(g => (
          <section key={g.b} className="mb-4">
            <div className={`mb-1.5 px-1 text-[12px] font-semibold ${g.b === 'over' ? 'text-[var(--mg-red)]' : 'text-[var(--mg-label2)]'}`}>{BUCKET_LABEL[g.b]} · {g.items.length}</div>
            <ul className={`${CARD} divide-y divide-[var(--mg-separator)] overflow-hidden`}>
              {g.items.map(r => {
                const inner = (
                  <>
                    <span className={`grid h-8 w-8 flex-none place-items-center rounded-full ${r.kind === 'call' ? 'bg-[var(--mg-greenBg)] text-[var(--mg-green)]' : 'bg-[var(--mg-fill2)] text-[var(--mg-label2)]'}`}>
                      {r.kind === 'call' ? <IconPhone s={15} /> : <IconCal s={15} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">{r.text}</span>
                      <span className="block truncate text-[12px] text-[var(--mg-label3)]">{KIND_LABEL[r.kind] ?? 'Дело'}{r.dealName ? ` · ${r.dealName}` : ''}{r.origin === 'amo' ? ' · amo' : ''}</span>
                    </span>
                    {r.who && <span className="hidden items-center gap-1.5 text-[12px] text-[var(--mg-label2)] sm:flex"><Avatar name={r.who} size={20} />{r.who}</span>}
                    <span className={`w-[92px] flex-none text-right text-[12px] tabular-nums ${g.b === 'over' ? 'font-medium text-[var(--mg-red)]' : 'text-[var(--mg-label2)]'}`}>{when(r.dueAt, g.b, now)}</span>
                    <span className="text-[var(--mg-label3)]">{r.url && !r.url.startsWith('/') ? <IconOpen s={14} /> : null}</span>
                  </>
                )
                const cls = 'flex items-center gap-3 px-3.5 py-2.5 hover:bg-[var(--mg-fill2)]'
                return (
                  <li key={r.key}>
                    {!r.url ? <div className={cls}>{inner}</div>
                      : !r.url.startsWith('/') ? <a href={r.url} target="_blank" rel="noreferrer" className={cls} title="Открыть в amo — задачу закрывают там">{inner}</a>
                        : <Link href={r.url} className={cls}>{inner}</Link>}
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
        {rows && <p className="mt-2 px-1 text-[11.5px] text-[var(--mg-label3)]">Задачи amo закрываются в amo — приложение их только показывает. Задачи сделок приложения — в карточке сделки.</p>}
      </div>
    </div>
  )
}
