'use client'

import { useCrmRefresh } from '@/lib/crm/useCrmRefresh'

import Link from 'next/link'
import { useRef, useCallback, useEffect, useState } from 'react'
import DealTasks from '@/app/deal/[id]/DealTasks'
import CallButton from '@/app/crm/CallButton'
import { fmtDue, quickDue } from '@/lib/crm/dealTasks'
import { cleanName } from '@/lib/crm/clientCard'
import { timerLevel, workMinutesBetween } from '@/lib/crm/responseTimer'
import { waitLabel } from '@/lib/crm/waitLabel'
import { NO_RESP, STUCK_DAYS, stuckByZone, type StuckSummary } from '@/lib/crm/stuckDeals'
import type { TodayItem, TodayLists } from '@/lib/crm/today'
import { Bar, LoadFail, SkeletonRows } from '@/app/crm/CrmUi'
import { loadJson } from '@/lib/toast'

type Person = { contact_id: number; name: string | null; state: string; waiting_since: string | null; last_text: string | null; channel: string | null; phone: string | null; last_at: string; fresh: boolean; owner: string | null }
type Staff = { id: string; name: string }
type Reminder = { id: number; contact_id: number; title: string; due_at: string; assignee_name: string | null; name: string | null; phone: string | null }
type Data = TodayLists & { waiting: Person[] | null; ball: Person[] | null; reminders?: Reminder[]; seeAll: boolean; mine: boolean; openDeals: number; at: string }
type Health = {
  silent: { channel: string; lastInAt: string | null; perDay: number; silentWorkDays: number }[]
  channels?: { channel: string; lastInAt: string | null }[]
  byOwner?: ManagerRow[]
  truncated?: boolean
  stats: { episodes: number; replied: number; within: number; byManager: { name: string; replied: number; within: number }[] }
}
type Big = 'call' | 'wait' | 'deals' | 'ball'

const RUB = new Intl.NumberFormat('ru-RU')
const MSK = 'Europe/Moscow'

const CH: Record<string, [string, string, string]> = {
  telegram: ['TG', 'Telegram', 'bg-[#e3f0f8] text-[#1d6a96]'],
  whatsapp: ['WA', 'WhatsApp', 'bg-[#e4f3e8] text-[#227a43]'],
  max: ['MX', 'Max', 'bg-[#ece9f7] text-[#5a46a8]'],
  avito: ['AV', 'Авито', 'bg-[#f1efe9] text-[#6b6656]'],
  site: ['СТ', 'Сайт', 'bg-[var(--mg-fill2)] text-[var(--mg-label2)]'],
  email: ['@', 'Почта', 'bg-[var(--mg-fill2)] text-[var(--mg-label2)]'],
}
const PHONE_PATH = 'M3 2h3l1.5 3.5-2 1.3a8 8 0 004 4l1.2-2L14 10.3V13a1 1 0 01-1 1A11 11 0 012 3a1 1 0 011-1z'

function ChBadge({ ch, missed }: { ch: string | null; missed?: boolean }) {
  if (missed || ch === 'phone' || !ch || !CH[ch]) {
    return (
      <span title="Звонок" className={`grid h-4 w-5 flex-none place-items-center rounded ${missed ? 'bg-[var(--mg-redBg)] text-[var(--mg-red)]' : 'bg-[var(--mg-fill2)] text-[var(--mg-label2)]'}`}>
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d={PHONE_PATH} />{missed && <path d="M10 2l4 4M14 2l-4 4" />}</svg>
      </span>
    )
  }
  const [code, label, cls] = CH[ch]
  return <span title={label} className={`grid h-4 w-5 flex-none place-items-center rounded text-[9px] font-bold tracking-[.2px] ${cls}`}>{code}</span>
}

const fmtPhone = (v: string) => `+7 ${v.slice(0, 3)} ${v.slice(3, 6)}-${v.slice(6, 8)}-${v.slice(8)}`
const T_CLS = { ok: 'text-[var(--mg-label3)]', warn: 'bg-[var(--mg-orangeBg)] text-[var(--mg-orange)]', late: 'bg-[var(--mg-redBg)] text-[var(--mg-red)]' } as const
const BTN = 'inline-flex min-h-9 items-center whitespace-nowrap rounded-[8px] border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-2 text-[12px] hover:bg-[var(--mg-fill2)]'

// «Сегодня» по утверждённому макету: три большие плитки-фильтра, один список по разделам,
// справа — скорость ответа и здоровье каналов. Каждое дело закрывается прямо из строки.
export default function TodayClient() {
  const [data, setData] = useState<Data | null>(null)
  const [health, setHealth] = useState<Health | null>(null)
  const [healthErr, setHealthErr] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [mine, setMine] = useState(false)
  const [big, setBig] = useState<Big | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [staff, setStaff] = useState<Staff[]>([])
  const [assigning, setAssigning] = useState<number | null>(null)

  const request = useRef(0)
  const load = useCallback(() => {
    const seq = ++request.current
    return loadJson<Data>(`/api/crm/today${mine ? '?scope=mine' : ''}`, { cache: 'no-store' })
      .then(r => {
        if (seq !== request.current) return
        if (r.error !== null) { setErr(r.error); return }
        setData(r.data); setErr(null); setNow(Date.now())
      })
  }, [mine])
  useCrmRefresh(load, !!open || !!assigning || !!big)
  useEffect(() => { load() }, [load])
  const loadHealth = useCallback(() =>
    loadJson<Health>('/api/crm/inbox/health', { cache: 'no-store' })
      .then(r => { if (r.error !== null) { setHealthErr(r.error); return } setHealth(r.data); setHealthErr(null) }), [])
  useEffect(() => { loadHealth() }, [loadHealth])
  const reloadHealth = () => { setHealthErr(null); void loadHealth() }
  const seeAll = !!data?.seeAll
  useEffect(() => {
    if (!seeAll) return
    loadJson<{ staff: Staff[] }>('/api/crm/inbox/staff', { cache: 'no-store' }).then(r => setStaff(r.error === null ? r.data.staff : []))
  }, [seeAll])

  // Ничей клиент → ответственный тем же действием, что в карточке «Входящих» (пишется только наша база).
  const assign = async (contactId: number, userId: string) => {
    if (!userId || assigning) return
    setAssigning(contactId)
    const res = await fetch(`/api/crm/inbox/${contactId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'assign', userId }) }).catch(() => null)
    setAssigning(null)
    if (!res) { setErr('Связь прервалась. Обновите список перед повторной попыткой.'); return }
    if (!res.ok) { const j = await res.json().catch(() => ({})); setErr(j.error ?? `Не назначилось: ошибка ${res.status}`); return }
    await load()
  }

  const remAct = async (r: Reminder, body: Record<string, unknown>) => {
    const res = await fetch(`/api/crm/inbox/${r.contact_id}/reminders`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.id, ...body }) }).catch(() => null)
    if (!res) { setErr('Связь прервалась. Обновите список перед повторной попыткой.'); return }
    if (!res.ok) { const j = await res.json().catch(() => ({})); setErr(j.error ?? `Не сохранилось: ошибка ${res.status}`); return }
    await load()
  }

  const move = async (taskId: number, at: string) => {
    const r = await fetch(`/api/crm/tasks/${taskId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ due_at: at }) }).catch(() => null)
    if (!r) { setErr('Связь прервалась. Обновите список перед повторной попыткой.'); return }
    if (!r.ok) { const j = await r.json().catch(() => ({})); setErr(j.error ?? `Не перенеслось: ошибка ${r.status}`); return }
    await load()
  }

  const d = new Date(now)
  const day = d.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: MSK })
  const missed = data?.waiting?.filter(w => w.state === 'missed') ?? []
  const waiting = data?.waiting?.filter(w => w.state !== 'missed') ?? []
  const ball = data?.ball ?? []
  const reminders = data?.reminders ?? []
  const remLate = reminders.filter(r => Date.parse(r.due_at) < now).length
  const dealsN = data ? data.late.length + data.today.length + data.noStep.length + reminders.length : 0
  const show = (k: Big) => !big || big === k

  const orphan = (p: Person) => !!data?.seeAll && !mine && !p.owner && staff.length > 0
  const personRow = (p: Person, kind: 'missed' | 'wait' | 'ball') => {
    const mins = p.waiting_since ? workMinutesBetween(new Date(p.waiting_since), d) : 0
    const level = timerLevel(mins, kind === 'missed' ? 'missed' : p.fresh ? 'new' : 'repeat')
    const ballDays = Math.floor((now - Date.parse(p.last_at)) / 86_400_000)
    const why = kind === 'missed' ? 'Пропущенный звонок · перезвонить' : kind === 'ball' ? 'Мяч у клиента · последнее слово ваше' : p.fresh ? 'Новый клиент · ждёт первого ответа' : 'Ждёт ответа'
    const href = `/crm/inbox?c=${p.contact_id}`
    return (
      <div key={`${kind}-${p.contact_id}`} className="grid grid-cols-[20px_1fr_auto] items-center gap-x-2.5 gap-y-1 border-b border-[var(--mg-separator)] px-3 py-2.5 last:border-b-0 hover:bg-[var(--mg-fill2)] md:grid-cols-[20px_170px_1fr_auto_auto] md:gap-3 md:px-3.5 md:py-[9px]">
        <ChBadge ch={p.channel} missed={kind === 'missed'} />
        <Link href={href} className="col-start-2 min-w-0">
          <b className="block truncate font-semibold">{p.name || (p.phone ? fmtPhone(p.phone) : 'Без имени')}</b>
          <span className="text-[11px] text-[var(--mg-label3)]">{p.name && p.phone ? fmtPhone(p.phone) : p.fresh ? 'новый номер' : ''}</span>
        </Link>
        <Link href={href} className="col-span-2 col-start-2 row-start-2 flex min-w-0 flex-col md:col-span-1 md:col-start-3 md:row-start-1">
          <span className="truncate text-[12px] text-[var(--mg-label2)]">{why}</span>
          <span className="truncate text-[var(--mg-label2)]">{p.last_text?.replace(/\s+/g, ' ') || (kind === 'missed' ? 'Пропущенный входящий' : 'Вложение')}</span>
        </Link>
        <span className="col-start-3 row-start-1 md:col-start-4">
          {kind === 'ball'
            ? <span className="whitespace-nowrap rounded px-1.5 py-px text-[11px] font-semibold text-[var(--mg-orange)] bg-[var(--mg-orangeBg)]">{ballDays} дн. молчит</span>
            : <span title="рабочие минуты: 9–18 МСК, выходные не считаются" className={`whitespace-nowrap rounded px-1.5 py-px text-[11px] font-semibold tabular-nums ${T_CLS[level]}`}>{waitLabel(mins, p.waiting_since, d)}</span>}
        </span>
        <span className="hidden md:block">
          {kind === 'missed' && p.phone
            ? <CallButton phone={`+7${p.phone}`} primary noMobile />
            : <Link href={href} className={BTN}>{kind === 'ball' ? 'Напомнить' : 'Ответить'}</Link>}
        </span>
        {orphan(p) && (
          <label className="col-span-2 col-start-2 flex items-center gap-2 text-[12px] md:col-span-3 md:col-start-3">
            <span className="whitespace-nowrap rounded bg-[var(--mg-orangeBg)] px-1.5 py-px text-[11px] font-semibold text-[var(--mg-orange)]">без ответственного</span>
            <select value="" disabled={assigning != null} onChange={e => assign(p.contact_id, e.target.value)}
              aria-label="Назначить ответственного" className="h-6 min-w-0 max-w-[220px] flex-1 rounded-[8px] border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-1.5 text-[12px]">
              <option value="">{assigning === p.contact_id ? 'Назначаю…' : 'Назначить…'}</option>
              {staff.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </label>
        )}
      </div>
    )
  }

  const sec = (title: string, n: number, tip?: string) => (
    <div className="flex items-center gap-2 border-y border-[var(--mg-separator)] bg-[var(--mg-surface2)] px-3.5 py-2 first:border-t-0">
      <h3 className="text-[13px] font-semibold text-[var(--mg-label)]">{title}</h3>
      <span className="tabular-nums text-[var(--mg-label3)]">{n}</span>
      {tip && <Help tip={tip} />}
    </div>
  )

  const dealSections = data ? [
    { key: 'late', title: 'Просрочено по сделкам', items: data.late },
    { key: 'today', title: 'На сегодня по сделкам', items: data.today },
    { key: 'noStep', title: 'Сделки без следующего шага', items: data.noStep },
  ].filter(s => s.items.length > 0) : []
  const anything = data && ((show('call') && missed.length) || (show('wait') && waiting.length) || (show('ball') && ball.length) || (show('deals') && dealsN))

  return (
    <div className="h-full overflow-auto px-3 pb-6 pt-3.5 md:px-6 md:pb-10 md:pt-5">
      <div className="mx-auto grid max-w-[1180px] gap-5 lg:grid-cols-[1fr_300px]">
        <div className="min-w-0">
          <div className="mb-3.5 flex flex-wrap items-baseline gap-x-2.5">
            <h1 className="m-0 text-[24px] font-semibold tracking-tight md:text-[28px]">Сегодня</h1>
            <span className="text-[var(--mg-label3)]">{day}{data ? ` · открытых сделок в приложении ${data.openDeals}` : ''}</span>
            {data?.seeAll && (
              <span className="ml-auto inline-flex rounded-[8px] bg-[var(--mg-fill)] p-0.5 text-[12px]">
                {[{ v: false, l: 'Все' }, { v: true, l: 'Мои' }].map(o => (
                  <button key={o.l} aria-pressed={mine === o.v} onClick={() => { if (mine !== o.v) { request.current++; setData(null); setMine(o.v) } }} className={`rounded px-2.5 py-0.5 ${mine === o.v ? 'bg-[var(--mg-surface)] font-semibold shadow-[0_1px_2px_rgba(0,0,0,.06)]' : 'text-[var(--mg-label2)]'}`}>{o.l}</button>
                ))}
              </span>
            )}
          </div>

          {err && <LoadFail title={data ? 'Не получилось' : 'Не загрузилось'} reason={err} onRetry={() => { setErr(null); load() }} className="mb-3" />}
          {!data && !err && (
            <>
              <div className="mb-4 grid grid-cols-2 gap-1.5 md:mb-[18px] md:grid-cols-4 md:gap-3">
                {[0, 1, 2, 3].map(i => (
                  <div key={i} className="flex flex-col gap-2 rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] p-2.5 md:px-4 md:py-3.5">
                    <Bar w={44} h={30} /><Bar w="70%" h={11} /><Bar w="85%" h={9} className="hidden md:block" />
                  </div>
                ))}
              </div>
              <div className="overflow-hidden rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)]">
                <div className="border-b border-[var(--mg-separator)] bg-[var(--mg-surface2)] px-3.5 py-2.5"><Bar w={110} h={9} /></div>
                <SkeletonRows n={6} />
              </div>
            </>
          )}

          {data && (
            <>
              <div className="mb-4 grid grid-cols-2 gap-1.5 md:mb-[18px] md:grid-cols-4 md:gap-3">
                <BigTile on={big === 'call'} onClick={() => setBig(big === 'call' ? null : 'call')} n={missed.length} tone="red" l="Перезвонить" d="пропущенные звонки без ответа" />
                <BigTile on={big === 'wait'} onClick={() => setBig(big === 'wait' ? null : 'wait')} n={waiting.length} l="Ждут ответа"
                  d={`из них новых клиентов ${waiting.filter(w => w.fresh).length}${data.seeAll && !mine ? ` · без ответственного ${waiting.filter(w => !w.owner).length}` : ''}`} />
                <BigTile on={big === 'ball'} onClick={() => setBig(big === 'ball' ? null : 'ball')} n={ball.length} tone="amber" l="Напомнить клиенту" d="последнее слово ваше, молчат 3+ дня" />
                <BigTile on={big === 'deals'} onClick={() => setBig(big === 'deals' ? null : 'deals')} n={dealsN} tone={data.late.length || remLate ? 'red' : undefined} l="Дела и напоминания"
                  d={`просрочено ${data.late.length + remLate}, на сегодня ${data.today.length + reminders.length - remLate}, без шага ${data.noStep.length}`} />
              </div>

              <div className="mb-2 flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold">{big ? {call:'Перезвонить',wait:'Ждут ответа',ball:'Напомнить клиенту',deals:'Дела и напоминания'}[big] : 'Очередь на сегодня'}</h2>
                {big && <button className="min-h-9 rounded px-2 text-sm text-[var(--mg-blue)] hover:underline" onClick={() => setBig(null)}>Все дела</button>}
              </div>
              {show('deals') && (
                <p className="mb-2 text-[12px] text-[var(--mg-label2)]">Задачи по сделкам — из M‑Glass App. Задачи из amoCRM здесь не отображаются.</p>
              )}
              <div className="overflow-hidden rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)]">
                {show('call') && missed.length > 0 && <>{sec('Перезвонить', missed.length, 'Пропущенные входящие, на которые ещё не перезвонили. «Позвонить» — через АТС: она звонит вам, вы берёте трубку, АТС набирает клиента.')}{missed.map(p => personRow(p, 'missed'))}</>}
                {show('wait') && waiting.length > 0 && <>{sec('Ждут ответа', waiting.length, 'Таймер считает рабочие минуты: 9:00–18:00 МСК, выходные не считаются. Красный — новый клиент ждёт больше 15 мин.')}{waiting.map(p => personRow(p, 'wait'))}</>}
                {show('ball') && ball.length > 0 && <>{sec('Напомнить о переписке', ball.length, 'Последнее слово ваше, клиент молчит 3 дня и больше. Явные обещания менеджера ответить сюда не попадают. Смотрим обращения за 14 дней.')}{ball.map(p => personRow(p, 'ball'))}</>}
                {show('deals') && reminders.length > 0 && <>
                  {sec('Напомнить клиентам', reminders.length, 'Напоминания по клиентам без сделки в приложении: просроченные и на сегодня. Ставятся в карточке клиента во «Входящих» — «Напомнить…».')}
                  {reminders.map(r => {
                    const late = Date.parse(r.due_at) < now
                    const href = `/crm/inbox?c=${r.contact_id}`
                    return (
                      <div key={`rem-${r.id}`} className="grid grid-cols-[1fr_auto] items-center gap-x-2.5 gap-y-1 border-b border-[var(--mg-separator)] px-3 py-2.5 last:border-b-0 hover:bg-[var(--mg-fill2)] md:grid-cols-[190px_1fr_auto_auto] md:gap-3 md:px-3.5 md:py-[9px]">
                        <Link href={href} className="min-w-0">
                          <b className="block truncate font-semibold">{cleanName(r.name) ?? (r.phone ? fmtPhone(r.phone) : 'Без имени')}</b>
                          {data.seeAll && !mine && r.assignee_name && <span className="text-[11px] text-[var(--mg-label3)]">{r.assignee_name}</span>}
                        </Link>
                        <Link href={href} className="col-span-2 row-start-2 truncate text-[var(--mg-label2)] md:col-span-1 md:col-start-2 md:row-start-1">{r.title}</Link>
                        <span className={`col-start-2 row-start-1 whitespace-nowrap rounded px-1.5 py-px text-[11px] font-semibold md:col-start-3 ${late ? 'bg-[var(--mg-redBg)] text-[var(--mg-red)]' : 'text-[var(--mg-label2)]'}`}>{fmtDue(r.due_at, now)}</span>
                        <span className="col-span-2 flex gap-1.5 md:col-span-1">
                          <button onClick={() => remAct(r, { done: true })} className={BTN}>Сделано</button>
                          <button onClick={() => remAct(r, { due_at: quickDue(now).find(q => q.label === 'Завтра 10:00')?.at })} className={BTN}>На завтра</button>
                        </span>
                      </div>
                    )
                  })}
                </>}
                {show('deals') && dealSections.map(s => (
                  <div key={s.key}>
                    {sec(s.title, s.items.length)}
                    {s.items.map(it => {
                      const id = `${s.key}:${it.task?.id ?? it.deal.id}`
                      return <DealRow key={id} it={it} now={now} late={s.key === 'late'} expanded={open === id}
                        onToggle={() => setOpen(open === id ? null : id)} onMove={move} onChanged={() => { setOpen(null); load() }} />
                    })}
                  </div>
                ))}
                {!anything && (
                  <div className="px-6 py-6 text-center text-[var(--mg-label3)]">
                    {big ? 'В этом разделе пусто.' : 'Здесь всё сделано: пропущенных и ждущих ответа нет, у каждой сделки есть следующий шаг.'}
                  </div>
                )}
              </div>
              {data.waiting == null && <p className="mt-3 text-[12px] text-[var(--mg-label3)]">«Перезвонить», «Ждут ответа» и «Мяч у клиента» видит только владелец — клиенты ещё не закреплены за менеджерами.</p>}
            </>
          )}
        </div>

        <aside className="flex flex-col gap-3">
          {data?.seeAll && <SpeedPanel week={health} weekError={healthErr} reloadWeek={reloadHealth} />}
          {data?.seeAll && <StuckPanel />}
          <ChannelsPanel h={health} err={healthErr} onRetry={reloadHealth} now={now} />
        </aside>
      </div>
    </div>
  )
}

function Help({ tip }: { tip: string }) {
  return (
    <button type="button" aria-label={tip} className="group relative inline-grid h-4 w-4 cursor-help place-items-center rounded-full border border-[var(--mg-separator)] text-[10px] text-[var(--mg-label3)]">
      ?
      <span className="pointer-events-none absolute left-[-8px] top-5 z-20 hidden w-[240px] rounded-[8px] bg-[var(--mg-tint)] px-2.5 py-2 text-[12px] font-normal normal-case leading-[1.4] tracking-normal text-[var(--mg-onTint)] group-hover:block group-focus:block">{tip}</span>
    </button>
  )
}

function BigTile({ n, l, d, tone, on, onClick }: { n: number; l: string; d: string; tone?: 'red' | 'amber'; on: boolean; onClick: () => void }) {
  return (
    <button aria-pressed={on} onClick={onClick}
      className={`flex flex-col gap-0.5 rounded-lg border bg-[var(--mg-surface)] p-2.5 text-left transition-colors md:px-4 md:py-3.5 ${on ? 'border-[var(--mg-label)] shadow-[inset_0_0_0_1px_var(--mg-label)]' : 'border-[var(--mg-separator)] hover:border-[var(--mg-label3)]'}`}>
      <span className={`text-[26px] font-semibold leading-[1.1] tracking-[-.5px] tabular-nums md:text-[34px] ${n && tone === 'red' ? 'text-[var(--mg-red)]' : n && tone === 'amber' ? 'text-[var(--mg-orange)]' : ''}`}>{n}</span>
      <span className="text-[12px] font-semibold leading-tight md:text-[13px]">{l}</span>
      <span className="hidden text-[12px] text-[var(--mg-label3)] md:block">{d}</span>
    </button>
  )
}

type ManagerRow = { name: string; episodes: number; replied: number; within: number; medianMin: number | null; noReply: number; missedCalls: number; missedNoCallback: number; byReplier: number }

// Скорость ответа по менеджерам для РОПа: за сегодня или 7 дней. Менеджер — ответственный за клиента,
// у незакреплённого клиента — тот, кто ответил (правило statsByManager в lib/crm/responseStats.ts).
function SpeedPanel({ week, weekError, reloadWeek }: { week: Health | null; weekError: string | null; reloadWeek: () => void }) {
  const [days, setDays] = useState<1 | 7>(7)
  const [day, setDay] = useState<Pick<Health, 'byOwner' | 'truncated'> | null>(null)
  const [dayError, setDayError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (days !== 1) return
    let stale = false
    loadJson<Pick<Health, 'byOwner' | 'truncated'>>('/api/crm/inbox/health?days=1', { cache: 'no-store' })
      .then(r => {
        if (stale) return
        if (r.error !== null) { setDayError(r.error); return }
        setDay(r.data)
        setDayError(null)
      })
    return () => { stale = true }
  }, [days, tick])
  const pick = (period: 1 | 7) => {
    if (period === days) return
    if (period === 7) reloadWeek()
    else { setDay(null); setDayError(null) }
    setDays(period)
  }
  const rows = days === 7 ? week : day
  const err = days === 7 ? weekError : dayError
  const list = rows ? rows.byOwner ?? [] : null
  const tot = list?.reduce((a, r) => ({ eps: a.eps + r.episodes, within: a.within + r.within, noCb: a.noCb + r.missedNoCallback }), { eps: 0, within: 0, noCb: 0 })
  return (
    <div className="rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] px-3.5 py-3">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[.4px] text-[var(--mg-label3)]">
        Скорость ответа
        <Help tip="Первый ответ на обращение в рабочих минутах (9–18 МСК, будни), норматив 15 минут. Менеджер — ответственный за клиента; если клиент не закреплён — тот, кто ответил. «Без ответа» — обращения, на которые ещё никто не ответил, «не перезвонили» — пропущенные звонки без перезвона." />
        <span className="ml-auto inline-flex rounded-[8px] bg-[var(--mg-fill)] p-0.5 normal-case tracking-normal">
          {([[1, 'Сегодня'], [7, '7 дней']] as const).map(([v, l]) => (
            <button key={v} onClick={() => pick(v)} className={`rounded px-2 py-px text-[11px] ${days === v ? 'bg-[var(--mg-surface)] font-semibold text-[var(--mg-label)] shadow-[0_1px_2px_rgba(0,0,0,.06)]' : 'text-[var(--mg-label2)]'}`}>{l}</button>
          ))}
        </span>
      </div>
      {err && <LoadFail reason={err} onRetry={() => {
        if (days === 7) reloadWeek()
        else { setDayError(null); setTick(t => t + 1) }
      }} className="mt-2 text-[12px]" />}
      {!list && !err && <PanelSkeleton rows={4} />}
      {list && tot && (
        <>
          <div className="mb-0.5 mt-1.5 flex items-baseline gap-1.5">
            <b className="text-[22px] font-semibold tabular-nums">{tot.within}</b>
            <span className="tabular-nums text-[var(--mg-label3)]">из {tot.eps}</span>
            <span className="text-[var(--mg-label2)]">за 15 мин</span>
            {tot.noCb > 0 && <span className="ml-auto rounded bg-[var(--mg-redBg)] px-1.5 py-px text-[11px] font-semibold text-[var(--mg-red)]">не перезвонили {tot.noCb}</span>}
          </div>
          <div className="mb-2 mt-1.5 h-1.5 overflow-hidden rounded-[3px] bg-[var(--mg-fill2)]"><i className="block h-full bg-[var(--mg-tint)]" style={{ width: `${tot.eps ? Math.round(tot.within / tot.eps * 100) : 0}%` }} /></div>
          {list.length === 0 && <div className="text-[12px] text-[var(--mg-label3)]">{days === 1 ? 'Сегодня обращений ещё не было.' : 'Обращений не было.'}</div>}
          {list.map(m => {
            const share = m.episodes ? m.within / m.episodes : 0
            return (
              <div key={m.name} className="border-t border-[var(--mg-separator)] py-1.5 text-[12px] first-of-type:border-t-0">
                <div className="flex items-center gap-2">
                  <span className="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full bg-[var(--mg-fill)] text-[10px] font-semibold text-[var(--mg-label2)]">{m.name[0]?.toUpperCase()}</span>
                  <span className="min-w-0 flex-1 truncate">{m.name}</span>
                  <span className={`tabular-nums ${m.episodes >= 5 && share < 0.5 ? 'font-semibold text-[var(--mg-red)]' : 'text-[var(--mg-label)]'}`}>{m.within} из {m.episodes}</span>
                </div>
                <div className="ml-[26px] text-[11px] text-[var(--mg-label3)]">
                  {m.medianMin != null ? `медиана ${m.medianMin} мин` : 'ответов нет'}
                  {m.noReply > 0 && <> · <span className="text-[var(--mg-orange)]">без ответа {m.noReply}</span></>}
                  {m.missedNoCallback > 0 && <> · <span className="text-[var(--mg-red)]">не перезвонили {m.missedNoCallback} из {m.missedCalls}</span></>}
                  {m.byReplier > 0 && <span title="Клиент не закреплён — засчитано тому, кто ответил"> · {m.byReplier} по ответу</span>}
                </div>
              </div>
            )
          })}
          {rows?.truncated && <div className="mt-1 text-[11px] text-[var(--mg-orange)]">Данные неполные: обращений больше 1000.</div>}
        </>
      )}
    </div>
  )
}

const ZONE_NAME: Record<string, string> = { '1': 'Квалификация', '2': 'Продажа', '3': 'Производство', null: 'Этап вне таблицы зон' }

// РОП: открытые сделки воронки без изменений STUCK_DAYS дней — по зонам и по ответственным.
// Данные — тот же ответ, что у воронки (/api/crm/pipeline, кэш снимка amo), только чтение.
function StuckPanel() {
  const [s, setS] = useState<StuckSummary | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const [all, setAll] = useState(false)
  useEffect(() => {
    loadJson<{ columns?: Parameters<typeof stuckByZone>[0] }>('/api/crm/pipeline')
      .then(r => { if (r.error !== null) { setErr(r.error); return } setS(stuckByZone(r.data.columns ?? [], Date.now())); setErr(null) })
  }, [tick])
  const people = s ? (all ? s.people : s.people.filter(p => p.stuck > 0 || p.noTask > 0).slice(0, 6)) : []
  return (
    <div className="rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] px-3.5 py-3">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[.4px] text-[var(--mg-label3)]">
        Зависшие сделки
        <Help tip={`Открытая сделка воронки «Продажи», в которой ничего не менялось ${STUCK_DAYS} дней и больше (по дате последнего изменения в amo или в приложении). Знаменатель — все открытые сделки зоны или менеджера. Зона — по таблице этапов (SYSTEM.md).`} />
      </div>
      {err && <LoadFail reason={err} onRetry={() => { setErr(null); setTick(t => t + 1) }} className="mt-2 text-[12px]" />}
      {!s && !err && <PanelSkeleton rows={4} />}
      {s && (
        <>
          <div className="mb-1 mt-1.5 flex items-baseline gap-1.5">
            <Link href="/crm/pipeline?preset=stuck" title="Открыть в воронке" className="text-[22px] font-semibold tabular-nums hover:underline">{s.total.stuck}</Link>
            <span className="tabular-nums text-[var(--mg-label3)]">из {s.total.open}</span>
            <span className="text-[var(--mg-label2)]">без движения {STUCK_DAYS}+ дн</span>
          </div>
          {s.zones.map(z => (
            <div key={String(z.zone)} className="flex items-center gap-2 border-t border-[var(--mg-separator)] py-1 text-[12px] first-of-type:border-t-0">
              <span className="min-w-0 flex-1 truncate">{z.zone ? `${z.zone} · ` : ''}{ZONE_NAME[String(z.zone)]}</span>
              <span className={`tabular-nums ${z.stuck ? 'text-[var(--mg-label)]' : 'text-[var(--mg-label3)]'}`}>{z.stuck} из {z.open}</span>
            </div>
          ))}
          <div className="mt-2 text-[11px] font-semibold uppercase tracking-[.4px] text-[var(--mg-label3)]">По ответственным</div>
          {people.length === 0 && <div className="text-[12px] text-[var(--mg-label3)]">Зависших и сделок без задач нет.</div>}
          {people.map(p => (
            <div key={p.name} className="flex items-center gap-2 py-1 text-[12px]">
              <span className="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full bg-[var(--mg-fill)] text-[10px] font-semibold text-[var(--mg-label2)]">{p.name[0]?.toUpperCase()}</span>
              <span className="min-w-0 flex-1 truncate" title={p.name}>{p.name}</span>
              {p.noTask > 0 && (p.name === NO_RESP
                ? <span className="whitespace-nowrap text-[11px] text-[var(--mg-orange)]">без задач {p.noTask}</span>
                : <Link href={`/crm/pipeline?task=none&resp=${encodeURIComponent(p.name)}`} title="Открытые сделки без задачи — открыть в воронке" className="whitespace-nowrap text-[11px] text-[var(--mg-orange)] hover:underline">без задач {p.noTask}</Link>)}
              {p.name === NO_RESP
                ? <span className="tabular-nums text-[var(--mg-label)]">{p.stuck} из {p.open}</span>
                : <Link href={`/crm/pipeline?preset=stuck&resp=${encodeURIComponent(p.name)}`} title="Зависшие — открыть в воронке" className="tabular-nums text-[var(--mg-label)] hover:underline">{p.stuck} из {p.open}</Link>}
            </div>
          ))}
          {s.people.length > people.length || all
            ? <button onClick={() => setAll(v => !v)} className="mt-1 text-[12px] text-[var(--mg-label2)] hover:text-[var(--mg-label)]">{all ? 'Свернуть' : `Все ответственные (${s.people.length})`}</button>
            : null}
        </>
      )}
    </div>
  )
}

const CH_NAME: Record<string, string> = { telegram: 'Telegram', whatsapp: 'WhatsApp', max: 'Max', avito: 'Авито', phone: 'Звонки', site: 'Сайт', email: 'Почта' }

function PanelSkeleton({ rows }: { rows: number }) {
  return (
    <div role="status" aria-label="Загружаю" className="mt-2.5 space-y-2.5">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-2"><Bar w={16} h={16} className="rounded-full" /><Bar w={`${40 + ((i * 19) % 30)}%`} h={10} /><Bar w={44} h={10} className="ml-auto" /></div>
      ))}
    </div>
  )
}

function ChannelsPanel({ h, err, onRetry, now }: { h: Health | null; err: string | null; onRetry: () => void; now: number }) {
  const when = (iso: string | null) => {
    if (!iso) return 'нет'
    const t = Date.parse(iso)
    return now - t < 86_400_000 && new Date(iso).toLocaleDateString('ru-RU', { timeZone: MSK }) === new Date(now).toLocaleDateString('ru-RU', { timeZone: MSK })
      ? new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: MSK })
      : new Date(iso).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', timeZone: MSK })
  }
  const silent = new Set(h?.silent.map(s => s.channel) ?? [])
  return (
    <div className="rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] px-3.5 py-3">
      <div className="text-[11px] font-semibold uppercase tracking-[.4px] text-[var(--mg-label3)]">Каналы</div>
      {!h ? (err ? <LoadFail reason={err} onRetry={onRetry} className="mt-2 text-[12px]" /> : <PanelSkeleton rows={5} />) : (
        <>
          <div className="mt-1.5">
            {(h.channels ?? []).map(c => (
              <div key={c.channel} className="flex items-center gap-2 py-1 text-[12px]">
                <span className={`h-[7px] w-[7px] flex-none rounded-full ${silent.has(c.channel) ? 'bg-[#d38a12]' : 'bg-[var(--mg-green)]'}`} />
                {CH_NAME[c.channel] ?? c.channel}
                <span className="ml-auto text-[var(--mg-label3)]">последнее {when(c.lastInAt)}</span>
              </div>
            ))}
          </div>
          {h.silent.map(s => (
            <div key={s.channel} className="mt-2 rounded-lg bg-[var(--mg-orangeBg)] px-3 py-2.5 text-[12px] leading-[1.45] text-[#6b4005]">
              <b>{CH_NAME[s.channel] ?? s.channel} молчит {s.silentWorkDays} раб. дн.</b> Последнее обращение {when(s.lastInAt)} — обычно приходит {s.perDay} в день. Похоже на обрыв приёма, а не на отсутствие клиентов.
            </div>
          ))}
        </>
      )}
    </div>
  )
}

function DealRow({ it, now, late, expanded, onToggle, onMove, onChanged }: {
  it: TodayItem; now: number; late: boolean; expanded: boolean
  onToggle: () => void; onMove: (taskId: number, at: string) => void; onChanged: () => void
}) {
  const { deal, task } = it
  return (
    <div className="border-b border-[var(--mg-separator)] last:border-b-0">
      <div className="grid grid-cols-[20px_1fr_auto] items-center gap-x-2.5 gap-y-1 px-3 py-2.5 hover:bg-[var(--mg-fill2)] md:grid-cols-[20px_170px_1fr_auto_auto] md:gap-3 md:px-3.5 md:py-[9px]">
        <span className="grid h-4 w-5 place-items-center rounded bg-[var(--mg-fill2)] text-[var(--mg-label2)]">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="1.5" y="2.5" width="3.5" height="11" rx="1" /><rect x="6.25" y="2.5" width="3.5" height="7" rx="1" /><rect x="11" y="2.5" width="3.5" height="9" rx="1" /></svg>
        </span>
        <Link href={`/crm/deal/${deal.id}`} className="min-w-0">
          <b className="block truncate font-semibold">{deal.client_name}</b>
          <span className="text-[11px] text-[var(--mg-label3)]">{deal.stage ?? ''}{deal.price ? ` · ${RUB.format(deal.price)} ₽` : ''}</span>
        </Link>
        <span className="col-span-2 col-start-2 row-start-2 flex min-w-0 flex-col md:col-span-1 md:col-start-3 md:row-start-1">
          <span className="truncate text-[12px] text-[var(--mg-label2)]">{task ? task.title : 'Следующий шаг не назначен'}{deal.manager ? ` · ${deal.manager}` : ''}</span>
          <span className="truncate text-[var(--mg-label2)]">{deal.title && deal.title !== deal.client_name ? deal.title : ''}</span>
        </span>
        <span className="col-start-3 row-start-1 md:col-start-4">
          <span className={`whitespace-nowrap rounded px-1.5 py-px text-[11px] font-semibold ${late ? T_CLS.late : task ? T_CLS.ok : T_CLS.warn}`}>
            {task ? fmtDue(task.due_at, now) : `с ${fmtDue(deal.updated_at, now)}`}
          </span>
        </span>
        <span className="col-span-3 flex flex-wrap items-center justify-end gap-1.5 md:col-span-1">
          {deal.phone && <CallButton dealId={deal.id} phone={deal.phone} compact noMobile />}
          {task && (
            <select value="" onChange={e => { if (e.target.value) onMove(task.id, e.target.value) }} className="h-6 rounded-[8px] border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-1.5 text-[12px]">
              <option value="">Перенести…</option>
              {quickDue(now).map(q => <option key={q.label} value={q.at}>{q.label}</option>)}
            </select>
          )}
          <button onClick={onToggle} className={expanded ? BTN : 'inline-flex h-6 items-center rounded-[8px] border border-[var(--mg-tint)] bg-[var(--mg-tint)] px-2 text-[12px] text-[var(--mg-onTint)] hover:bg-[var(--mg-tint)]'}>
            {expanded ? 'Свернуть' : task ? 'Выполнено' : 'Запланировать'}
          </button>
        </span>
      </div>
      {expanded && (
        <div className="border-t border-[var(--mg-separator)] bg-[var(--mg-surface2)] px-3.5 py-3">
          <DealTasks dealId={deal.id} closed={false} onChanged={onChanged} startMode={task ? 'done' : 'plan'} />
        </div>
      )}
    </div>
  )
}
