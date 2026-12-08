'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Tile, PageHeader, Skeleton, LoadFail, Empty, Avatar, CARD, IconList, IconUser, IconClock, IconAlert, IconSearch } from '@/components/mg'
import type { ClientRow } from '@/app/api/crm/clients/route'

type View = 'all' | 'week' | 'mine' | 'free'
type Counts = { all: number; mine: number; free: number | null; week: number }

const CH_LABEL: Record<string, string> = { whatsapp: 'WA', telegram: 'TG', max: 'MAX', avito: 'Авито', email: 'Почта' }
const phone = (v: string) => v.length === 10 ? `+7 ${v.slice(0, 3)} ${v.slice(3, 6)}-${v.slice(6, 8)}-${v.slice(8)}` : v

function ago(iso: string | null) {
  if (!iso) return '—'
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000)
  if (m < 60) return `${Math.max(m, 1)} мин назад`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} ч назад`
  const d = Math.round(h / 24)
  if (d < 30) return `${d} дн. назад`
  return new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: d > 300 ? 'numeric' : undefined })
}

export default function ClientsClient() {
  const [rows, setRows] = useState<ClientRow[] | null>(null)
  const [counts, setCounts] = useState<Counts | null>(null)
  const [seeAll, setSeeAll] = useState(false)
  const [limited, setLimited] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [view, setView] = useState<View>('all')
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')

  useEffect(() => { const t = setTimeout(() => setQuery(q.trim()), 300); return () => clearTimeout(t) }, [q])

  const load = useCallback((v: View, s: string) => {
    fetch(`/api/crm/clients?view=${v}${s ? `&q=${encodeURIComponent(s)}` : ''}`, { cache: 'no-store' })
      .then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? r.status); return j })
      .then(j => { setErr(null); setRows(j.rows); if (j.counts) setCounts(j.counts); setSeeAll(j.seeAll); setLimited(j.limited) })
      .catch(e => setErr(String(e.message ?? e)))
  }, [])
  useEffect(() => { load(view, query) }, [load, view, query])

  const pick = (v: View) => { setRows(null); setView(view === v ? 'all' : v) }

  return (
    <div className="mx-auto max-w-[980px] px-4 py-5 md:px-6">
      <PageHeader title="Клиенты" sub={seeAll ? 'Розничные клиенты из всех каналов: звонки, WhatsApp, Telegram, Авито' : 'Клиенты, закреплённые за вами'} />

      <div className={`mt-4 grid grid-cols-2 gap-2.5 ${seeAll ? 'md:grid-cols-4' : 'md:grid-cols-2'}`}>
        <Tile label="Все" tone="plain" icon={<IconList s={16} />} count={counts?.all ?? '…'} active={view === 'all'} onClick={() => pick('all')} />
        <Tile label="Были на связи за 7 дней" tone="green" icon={<IconClock s={16} />} count={counts?.week ?? '…'} active={view === 'week'} onClick={() => pick('week')} />
        {seeAll && <Tile label="Мои" tone="blue" icon={<IconUser s={16} />} count={counts?.mine ?? '…'} active={view === 'mine'} onClick={() => pick('mine')} />}
        {seeAll && <Tile label="Без ответственного" tone="orange" icon={<IconAlert s={16} />} count={counts?.free ?? '…'} active={view === 'free'} onClick={() => pick('free')} />}
      </div>

      <label className="mt-4 flex h-9 items-center gap-2 rounded-[10px] bg-[var(--mg-fill2)] px-3 text-[var(--mg-label3)]">
        <IconSearch s={15} />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Имя или телефон"
          className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--mg-label)] outline-none placeholder:text-[var(--mg-label3)]" />
      </label>

      <div className="mt-4">
        {err && <LoadFail reason={err} onRetry={() => load(view, query)} />}
        {!rows && !err && <div className={`${CARD} space-y-3 p-4`}>{[0, 1, 2, 3, 4].map(i => <Skeleton key={i} h={14} w={`${90 - i * 9}%`} />)}</div>}
        {rows && !rows.length && <Empty title="Клиентов не нашлось" sub={query ? 'Попробуйте другое имя или последние цифры телефона' : undefined} />}
        {rows && rows.length > 0 && (
          <ul className={`${CARD} divide-y divide-[var(--mg-separator)] overflow-hidden`}>
            {rows.map(r => {
              const phones = r.channels.filter(c => c.kind === 'phone')
              const other = [...new Set(r.channels.filter(c => c.kind !== 'phone').map(c => CH_LABEL[c.kind] ?? c.kind))]
              return (
                <li key={r.id}>
                  <Link href={`/crm/inbox?c=${r.id}`} className="flex items-center gap-3 px-3.5 py-2.5 hover:bg-[var(--mg-fill2)]">
                    <Avatar name={r.name} size={32} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">{r.name || 'Без имени'}</span>
                      <span className="flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--mg-label3)]">
                        {phones[0] && <span className="tabular-nums">{phone(phones[0].value)}</span>}
                        {other.map(o => <span key={o} className="rounded-[5px] bg-[var(--mg-fill2)] px-1.5 text-[11px] text-[var(--mg-label2)]">{o}</span>)}
                      </span>
                    </span>
                    <span className="hidden w-[150px] items-center gap-1.5 truncate text-[12px] text-[var(--mg-label2)] sm:flex">
                      {r.owner_name ? <><Avatar name={r.owner_name} size={20} />{r.owner_name}</> : <span className="text-[var(--mg-orange)]">без ответственного</span>}
                    </span>
                    <span className="w-[100px] flex-none text-right text-[12px] text-[var(--mg-label2)]">{ago(r.last_activity_at)}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
        {limited && <p className="mt-2 px-1 text-[11.5px] text-[var(--mg-label3)]">Показаны 300 самых свежих — остальных найдёт поиск по имени или телефону.</p>}
      </div>
    </div>
  )
}
