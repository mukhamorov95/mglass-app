'use client'

import { useEffect, useState } from 'react'
import { PageHeader, Segmented, Skeleton, LoadFail, Empty, Avatar, CARD, Kpi } from '@/components/mg'
import type { UsagePerson } from '@/app/api/crm/team-usage/route'

const tm = (iso: string | null) => iso ? new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' }) : '—'
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', weekday: 'short', timeZone: 'Europe/Moscow' })
const pct = (a: number, b: number) => b ? Math.round(a / b * 100) : 0

export default function TeamClient() {
  const [days, setDays] = useState<'7' | '14' | '30'>('14')
  const [data, setData] = useState<{ people: UsagePerson[]; from: string; days: number } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    fetch(`/api/crm/team-usage?days=${days}`, { cache: 'no-store' })
      .then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? r.status); return j })
      .then(j => { if (live) { setData(j); setErr(null) } }, e => { if (live) setErr(String(e.message ?? e)) })
    return () => { live = false }
  }, [days])

  const people = data?.people ?? []
  const inCrm = people.filter(p => p.crm > 0).length
  const crmTotal = people.reduce((a, p) => a + p.crm, 0)
  const crmPhone = people.reduce((a, p) => a + p.crmPhone, 0)

  return (
    <div className="mx-auto max-w-[1040px] px-4 py-5 md:px-6">
      <PageHeader title="Кто и с чего работает"
        sub="Переходы по страницам приложения: сколько раз открывали CRM и с какого устройства. Работа в amo здесь не видна."
        right={<Segmented value={days} onChange={setDays} items={[{ id: '7', label: '7 дней' }, { id: '14', label: '14 дней' }, { id: '30', label: '30 дней' }]} />} />

      {err && <div className="mt-4"><LoadFail reason={err} /></div>}
      {!data && !err && <div className={`${CARD} mt-4 space-y-3 p-4`}>{[0, 1, 2, 3].map(i => <Skeleton key={i} h={14} w={`${90 - i * 10}%`} />)}</div>}

      {data && (
        <>
          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <Kpi label="Открывали CRM" value={`${inCrm} из ${people.length}`} sub={`менеджеров и РОП за ${data.days} дн.`} tone={inCrm ? undefined : 'red'} />
            <Kpi label="Переходов в CRM" value={crmTotal} sub="открытий страниц воронки, «Сегодня», «Входящих», карточек" />
            <Kpi label="Из них с телефона" value={`${pct(crmPhone, crmTotal)} %`} sub={`${crmPhone} из ${crmTotal}; основное место — компьютер`} tone={pct(crmPhone, crmTotal) > 50 ? 'orange' : undefined} />
          </div>

          {!people.length && <div className="mt-4"><Empty title="Нет сотрудников с ролью менеджера или РОПа" /></div>}
          <div className={`${CARD} mt-4 overflow-hidden`}>
            <div className="hidden grid-cols-[1fr_90px_90px_110px_120px] gap-3 border-b border-[var(--mg-separator)] px-4 py-2 text-[11.5px] text-[var(--mg-label3)] md:grid">
              <span>Сотрудник</span><span className="text-right">Дней в CRM</span><span className="text-right">Переходов</span><span className="text-right">С телефона</span><span className="text-right">Всё приложение</span>
            </div>
            {people.map(p => {
              const phoneShare = pct(p.crmPhone, p.crm)
              return (
                <div key={p.id} className="border-b border-[var(--mg-separator)] last:border-0">
                  <button onClick={() => setOpen(open === p.id ? null : p.id)} aria-expanded={open === p.id}
                    className="grid w-full grid-cols-[1fr_auto] items-center gap-3 px-4 py-2.5 text-left hover:bg-[var(--mg-fill2)] md:grid-cols-[1fr_90px_90px_110px_120px]">
                    <span className="flex min-w-0 items-center gap-2"><Avatar name={p.name} size={26} /><span className="truncate font-medium">{p.name}</span>{p.role === 'commercial' && <span className="text-[11px] text-[var(--mg-label3)]">РОП</span>}</span>
                    <span className={`text-right tabular-nums ${p.crmDays ? '' : 'text-[var(--mg-red)]'}`}>{p.crmDays}<span className="md:hidden"> дн. в CRM</span></span>
                    <span className="hidden text-right tabular-nums md:block">{p.crm}</span>
                    <span className={`hidden text-right tabular-nums md:block ${phoneShare > 50 ? 'text-[var(--mg-orange)]' : ''}`}>{p.crm ? `${phoneShare} %` : '—'}</span>
                    <span className="hidden text-right tabular-nums text-[var(--mg-label2)] md:block">{p.app} · {p.appDays} дн.</span>
                  </button>
                  {open === p.id && (
                    <div className="bg-[var(--mg-fill2)] px-4 py-2">
                      {!p.days.length && <p className="py-1 text-[12px] text-[var(--mg-label3)]">За период приложение не открывал.</p>}
                      {p.days.slice().reverse().map(d => (
                        <div key={d.day} className="grid grid-cols-[110px_1fr_auto] items-center gap-3 py-1 text-[12.5px]">
                          <span className="text-[var(--mg-label2)]">{dayLabel(d.day)}</span>
                          <span className="flex items-center gap-2">
                            <span className="h-1.5 rounded-full bg-[var(--mg-blue)]" style={{ width: Math.min(d.crm * 4, 240) }} />
                            <span className="tabular-nums">{d.crm ? `CRM ${d.crm}` : 'CRM не открывал'}</span>
                            <span className="text-[var(--mg-label3)]">· всего {d.app}{d.phone ? `, с телефона ${d.phone}` : ''}</span>
                          </span>
                          <span className="tabular-nums text-[var(--mg-label3)]">{tm(d.first)}–{tm(d.last)}</span>
                        </div>
                      ))}
                      <p className="pt-1 text-[11px] text-[var(--mg-label3)]">Время — первый и последний заход в приложение за день, а не отработанные часы.</p>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
