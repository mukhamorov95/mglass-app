'use client'

import TelegramLinkButton from '@/components/shopBoard/TelegramLinkButton'
import { useCallback, useEffect, useState } from 'react'
import { telHref } from '@/lib/b2c/phoneKey'
import type { InstallerStats, Trip, WeekDay } from '@/lib/installations/installers'

// Кабинет монтажника (docs/installations/INSTALLER_CABINET.md). Две вкладки:
// «Неделя» — что висит незакрытым и выезды на 7 дней вперёд с адресом, пропуском и телефоном;
// «Статистика» — свой месяц: выезды, закрыто, висит, доделки, рекламации, «с первого раза».
// Монтажник сам отмечает выезд «Сделано» или «Не закончено» с причиной — вечерние
// сообщения «задание на завтра» больше не нужны. Владелец и логист выбирают любого.

type Data = {
  today: string
  month: string
  me: { id: number; name: string; photo_url: string | null } | null
  installers?: { id: number; name: string }[]
  week?: { hanging: Trip[]; days: WeekDay[] }
  stats?: InstallerStats
  monthTrips?: Trip[]
  error?: string
}

const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']
const MON = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь']
const dateLabel = (d: string) => { const x = new Date(d + 'T00:00:00Z'); return `${WD[x.getUTCDay()]}, ${x.getUTCDate()} ${MON[x.getUTCMonth()]}` }
const shiftMonth = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1 + n, 1))
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`
}

const KIND: Record<Trip['kind'], { label: string; cls: string } | null> = {
  install: null,
  claim:  { label: 'Рекламация', cls: 'bg-red-50 text-red-700' },
  rework: { label: 'Доделка',    cls: 'bg-amber-50 text-amber-800' },
  stage:  { label: 'Этап',       cls: 'bg-[#f0f0ec] text-[#6b6b66]' },
}

export default function InstallerCabinet() {
  const [tab, setTab] = useState<'week' | 'stats'>('week')
  const [month, setMonth] = useState<string | null>(null)
  // undefined — ещё не прочитали ?installerId из адреса (ссылка «Кабинет» с экрана «Монтажники»)
  const [who, setWho] = useState<number | null | undefined>(undefined)
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<number | null>(null)
  const [noteFor, setNoteFor] = useState<number | null>(null)
  const [note, setNote] = useState('')
  const [flash, setFlash] = useState('')

  useEffect(() => {
    const id = Number(new URLSearchParams(window.location.search).get('installerId'))
    // eslint-disable-next-line react-hooks/set-state-in-effect -- адрес читается только в браузере
    setWho(id > 0 ? id : null)
  }, [])

  const load = useCallback(async () => {
    if (who === undefined) return
    setLoading(true)
    const q = new URLSearchParams()
    if (month) q.set('month', month)
    if (who) q.set('installerId', String(who))
    const res = await fetch(`/api/installer/me?${q}`)
    const json = await res.json().catch(() => ({ error: 'Сервер не ответил' }))
    setData(res.ok ? json : { error: json.error ?? 'Ошибка', today: '', month: '', me: null })
    setLoading(false)
  }, [month, who])

  // eslint-disable-next-line react-hooks/set-state-in-effect -- загрузка с сервера при открытии и смене месяца
  useEffect(() => { load() }, [load])

  async function mark(t: Trip, status: 'done' | 'unfinished' | 'planned', why?: string) {
    setBusy(t.id)
    const res = await fetch(`/api/installer/trips/${t.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, note: why }),
    })
    const json = await res.json().catch(() => ({}))
    setBusy(null)
    if (!res.ok) { setFlash(json.error ?? 'Не получилось'); return }
    setNoteFor(null); setNote('')
    setFlash(status === 'done' ? 'Отмечено: сделано' : status === 'unfinished' ? 'Отмечено: не закончено' : 'Вернули в работу')
    load()
  }

  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(''), 2500); return () => clearTimeout(t) }, [flash])

  if (loading && !data) return <div className="p-6 text-[13px] text-[#9a9a95]">Загружаю выезды…</div>
  if (data?.error) return <div className="p-6 text-[13px] text-red-700">{data.error}</div>
  if (!data?.me) return <div className="p-6 text-[13px] text-[#6b6b66]">Монтажников пока нет — добавьте их на экране «Монтажники».</div>

  const today = data.today
  const ym = month ?? data.month

  const card = (t: Trip) => {
    const k = KIND[t.kind]
    const tel = t.phone ? telHref(t.phone) : null
    const canMark = !!t.scheduled_date && t.scheduled_date <= today
    const time = [t.time_from, t.time_to].filter(Boolean).join('–')
    return (
      <div key={t.id} className={`bg-white rounded-xl border p-3.5 ${t.status === 'done' ? 'border-emerald-200' : t.status === 'unfinished' ? 'border-red-200' : 'border-[#e4e4e0]'} ${busy === t.id ? 'opacity-50' : ''}`}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[15px] font-semibold text-[#111110] leading-tight">
              {time || 'Время уточнить'}
              {t.scheduled_date && t.scheduled_date !== today && <span className="ml-2 text-[12px] font-normal text-[#9a9a95]">{dateLabel(t.scheduled_date)}</span>}
            </div>
            <div className="text-[13px] text-[#4b4b47] mt-0.5">
              <span className="font-mono">№ {t.order_no}</span>{t.title ? ` · ${t.title}` : ''}
            </div>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            {k && <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${k.cls}`}>{k.label}</span>}
            {t.status === 'done' && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">сделано</span>}
            {t.status === 'unfinished' && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-100 text-red-700">не закончено</span>}
          </div>
        </div>

        <div className="mt-2 space-y-1 text-[13px] text-[#111110]">
          {t.client_name && <div>👤 {t.client_name}</div>}
          {t.phone && (tel
            ? <a href={tel} className="block font-mono text-blue-700">📞 {t.phone}</a>
            : <div className="font-mono">📞 {t.phone}</div>)}
          {t.contact_before && <div className="text-[12px] text-[#6b6b66]">Позвонить клиенту {t.contact_before}</div>}
          {t.address && (
            <div>📍 {t.address}{' '}
              <a href={`https://yandex.ru/maps/?text=${encodeURIComponent(t.address)}`} target="_blank" rel="noopener noreferrer" className="text-blue-700 text-[12px]">на карте</a>
            </div>
          )}
          {t.entry_note && <div className="text-[12px] text-[#4b4b47]">🔑 {t.entry_note}</div>}
          {t.comment && <div className="text-[12px] text-[#4b4b47] whitespace-pre-line">💬 {t.comment}</div>}
          {t.crew_members && t.crew_members.length > 1 && <div className="text-[12px] text-[#9a9a95]">Едут: {t.crew_members.join(', ')}</div>}
          {t.status === 'unfinished' && t.result_note && <div className="text-[12px] text-red-700">Осталось: {t.result_note}</div>}
        </div>

        {canMark && t.status !== 'done' && noteFor !== t.id && (
          <div className="mt-3 flex gap-2">
            <button onClick={() => mark(t, 'done')} disabled={busy === t.id}
              className="flex-1 text-[13px] font-semibold bg-emerald-600 text-white rounded-lg py-2.5 active:bg-emerald-700">✓ Сделано</button>
            {t.status !== 'unfinished' && (
              <button onClick={() => { setNoteFor(t.id); setNote('') }} disabled={busy === t.id}
                className="flex-1 text-[13px] font-semibold border border-[#e4e4e0] text-[#111110] rounded-lg py-2.5">Не закончено</button>
            )}
          </div>
        )}
        {noteFor === t.id && (
          <div className="mt-3 space-y-2">
            <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} autoFocus
              placeholder="Что осталось и почему: не привезли уплотнитель, клиент перенёс…"
              className="w-full text-[13px] border border-[#e4e4e0] rounded-lg p-2" />
            <div className="flex gap-2">
              <button onClick={() => mark(t, 'unfinished', note)} disabled={!note.trim() || busy === t.id}
                className="flex-1 text-[13px] font-semibold bg-red-600 text-white rounded-lg py-2 disabled:opacity-40">Отметить</button>
              <button onClick={() => setNoteFor(null)} className="px-3 text-[13px] text-[#9a9a95]">отмена</button>
            </div>
          </div>
        )}
        {t.status === 'done' && t.scheduled_date && t.scheduled_date >= today && (
          <button onClick={() => mark(t, 'planned')} className="mt-2 text-[12px] text-[#9a9a95]">отменить отметку</button>
        )}
      </div>
    )
  }

  const s = data.stats
  const tiles: { label: string; value: string | number; tone?: 'good' | 'bad' }[] = s ? [
    { label: 'Выездов', value: s.trips },
    { label: 'Закрыто', value: s.done, tone: 'good' },
    { label: 'Висит незакрытым', value: s.hanging, tone: s.hanging ? 'bad' : undefined },
    { label: 'Впереди', value: s.upcoming },
    { label: 'Монтажей', value: s.installs },
    { label: 'Доделок', value: s.reworks, tone: s.reworks ? 'bad' : undefined },
    { label: 'Рекламаций', value: s.claims, tone: s.claims ? 'bad' : undefined },
    { label: 'С первого раза', value: s.firstTimePct == null ? '—' : `${s.firstTimePct}%`, tone: s.firstTimePct != null && s.firstTimePct >= 85 ? 'good' : undefined },
  ] : []

  return (
    <div className="max-w-xl mx-auto px-3 py-4 pb-24">
      <div className="flex items-center gap-3 mb-3">
        {data.me.photo_url
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={data.me.photo_url} alt="" className="w-11 h-11 rounded-full object-cover" />
          : <div className="w-11 h-11 rounded-full bg-sky-100 text-sky-800 flex items-center justify-center font-bold">{data.me.name.slice(0, 1)}</div>}
        <div className="flex-1 min-w-0">
          <div className="text-[17px] font-semibold text-[#111110]">{data.me.name}</div>
          <div className="text-[12px] text-[#9a9a95]">Сегодня {dateLabel(today)}</div>
        </div>
        {!data.installers && <TelegramLinkButton detail="Каждый вечер в 18:00 сюда придут ваши выезды на завтра: время, адрес, телефон и что везти. Ссылка действует 15 минут." />}
        {data.installers && (
          <select value={data.me.id} onChange={e => setWho(Number(e.target.value))}
            className="text-[13px] border border-[#e4e4e0] rounded-lg px-2 py-1.5 bg-white">
            {data.installers.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
        )}
      </div>

      <div className="flex gap-1 bg-[#f0f0ec] rounded-lg p-1 mb-4">
        {([['week', 'Неделя'], ['stats', 'Статистика']] as const).map(([v, l]) => (
          <button key={v} onClick={() => setTab(v)}
            className={`flex-1 text-[13px] py-1.5 rounded-md ${tab === v ? 'bg-white font-semibold text-[#111110] shadow-sm' : 'text-[#6b6b66]'}`}>{l}</button>
        ))}
      </div>

      {tab === 'week' && data.week && (
        <div className="space-y-5">
          {data.week.hanging.length > 0 && (
            <section>
              <h2 className="text-[13px] font-bold text-red-700 mb-2">Висит незакрытым · {data.week.hanging.length}</h2>
              <p className="text-[12px] text-[#6b6b66] -mt-1 mb-2">День выезда прошёл, а отметки нет. Закройте или напишите, что осталось.</p>
              <div className="space-y-2">{data.week.hanging.map(card)}</div>
            </section>
          )}
          {data.week.days.map((d, i) => (
            <section key={d.date}>
              <h2 className="text-[13px] font-bold text-[#111110] mb-2">
                {i === 0 ? 'Сегодня' : i === 1 ? 'Завтра' : ''}{i < 2 ? ' · ' : ''}{dateLabel(d.date)}
                <span className="ml-2 font-normal text-[#9a9a95]">{d.trips.length ? `${d.trips.length} выезд${d.trips.length === 1 ? '' : d.trips.length < 5 ? 'а' : 'ов'}` : 'выездов нет'}</span>
              </h2>
              {d.trips.length > 0 && <div className="space-y-2">{d.trips.map(card)}</div>}
            </section>
          ))}
        </div>
      )}

      {tab === 'stats' && s && (
        <div>
          <div className="flex items-center justify-between mb-3">
            <button onClick={() => setMonth(shiftMonth(ym, -1))} className="px-3 py-1 text-[15px] text-[#6b6b66]">‹</button>
            <div className="text-[14px] font-semibold">{MONTHS[Number(ym.slice(5)) - 1]} {ym.slice(0, 4)}</div>
            <button onClick={() => setMonth(shiftMonth(ym, 1))} className="px-3 py-1 text-[15px] text-[#6b6b66]">›</button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {tiles.map(t => (
              <div key={t.label} className={`rounded-xl border p-3 ${t.tone === 'good' ? 'bg-emerald-50 border-emerald-100' : t.tone === 'bad' ? 'bg-red-50 border-red-100' : 'bg-white border-[#e4e4e0]'}`}>
                <div className="text-[11px] text-[#6b6b66]">{t.label}</div>
                <div className={`text-[22px] font-semibold ${t.tone === 'good' ? 'text-emerald-700' : t.tone === 'bad' ? 'text-red-700' : 'text-[#111110]'}`}>{t.value}</div>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-[#9a9a95] mt-2">
            «С первого раза» — монтажи, после которых по этому заказу не было доделки или рекламации.
            Сами отметили в кабинете: {s.selfClosed} из {s.done}.
          </p>
          <h3 className="text-[13px] font-bold mt-5 mb-2">Выезды месяца</h3>
          <div className="bg-white rounded-xl border border-[#e4e4e0] divide-y divide-[#f0f0ec]">
            {(data.monthTrips ?? []).map(t => (
              <div key={t.id} className="px-3 py-2 flex items-center gap-2 text-[12px]">
                <span className="w-20 shrink-0 text-[#6b6b66]">{t.scheduled_date ? dateLabel(t.scheduled_date) : '—'}</span>
                <span className="font-mono shrink-0">{t.order_no}</span>
                <span className="flex-1 truncate text-[#4b4b47]">{t.title ?? ''}</span>
                {KIND[t.kind] && <span className={`text-[9px] font-bold px-1 rounded ${KIND[t.kind]!.cls}`}>{KIND[t.kind]!.label}</span>}
                <span className={t.status === 'done' ? 'text-emerald-700' : t.status === 'unfinished' || (t.scheduled_date ?? '') < today ? 'text-red-700' : 'text-[#9a9a95]'}>
                  {t.status === 'done' ? '✓' : t.status === 'unfinished' || (t.scheduled_date ?? '') < today ? '!' : '·'}
                </span>
              </div>
            ))}
            {!data.monthTrips?.length && <div className="px-3 py-4 text-[12px] text-[#9a9a95]">В этом месяце выездов нет</div>}
          </div>
        </div>
      )}

      {flash && <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-[#111110] text-white text-[13px] rounded-lg px-4 py-2 shadow-lg">{flash}</div>}
    </div>
  )
}
