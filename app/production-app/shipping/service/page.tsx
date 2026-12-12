'use client'

import Link from 'next/link'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { DispatchItem, DispatchTask } from '@/lib/serviceDispatch/model'

const API = '/api/production/service-dispatch'
type Done = Pick<DispatchTask, 'id' | 'deal_id' | 'order_no' | 'assignee_id' | 'items' | 'due_on' | 'done_at'>
type Queue = { tasks: DispatchTask[]; done: Done[]; staff: { id: string; name: string }[]; canCreate: boolean; today: string; tomorrow: string }
const field = 'w-full rounded-lg border border-[#d1d1cb] bg-white px-3 py-2 text-[16px] text-[#111110]'
const action = 'min-h-11 rounded-lg bg-[#111110] px-4 py-2 text-[13px] font-semibold text-white disabled:opacity-40'
const itemSummary = (items: DispatchItem[]) => items.map(i => i.name + ' · ' + i.quantity + ' шт.').join('; ')
const orderLabel = (t: Pick<DispatchTask, 'order_no' | 'deal_id'>) => t.order_no ? 'Заказ №' + t.order_no : 'Сделка #' + t.deal_id

async function request<T>(init?: RequestInit): Promise<T> {
  const res = await fetch(API, { cache: 'no-store', ...init })
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) throw new Error(data?.error ?? 'Не удалось загрузить. Повторите.')
  return data as T
}

export default function ServiceDispatchPage() {
  const [queue, setQueue] = useState<Queue | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  const [lines, setLines] = useState([0])
  const [blockedTask, setBlockedTask] = useState<string | null>(null)
  const [blocker, setBlocker] = useState('')
  const requestId = useRef<string | null>(null)
  const lineId = useRef(1)

  useEffect(() => {
    let alive = true
    request<Queue>().then(data => { if (alive) setQueue(data) })
      .catch(e => { if (alive) setError(e instanceof Error ? e.message : 'Не загрузилось') })
    return () => { alive = false }
  }, [retry])

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const form = e.currentTarget
    const fd = new FormData(form)
    setBusy(true); setError(''); setMessage('')
    try {
      requestId.current ??= crypto.randomUUID()
      const saved = await request<{ id: string; alreadySaved?: boolean }>({
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: requestId.current, deal_id: fd.get('deal_id'), assignee_id: fd.get('assignee_id'),
          contact: fd.get('contact'), address: fd.get('address'), due_on: fd.get('due_on'), note: fd.get('note'),
          items: lines.map(i => ({ name: fd.get('item-' + i), quantity: Number(fd.get('qty-' + i)) })),
        }),
      })
      requestId.current = null
      form.reset(); setLines([0])
      setMessage(saved.alreadySaved ? 'Поручение уже было сохранено. Проверьте его в списке.' : 'Поручение назначено.')
      setRetry(v => v + 1)
    } catch (e) { setError(e instanceof Error ? e.message : 'Не сохранилось') } finally { setBusy(false) }
  }

  async function mark(id: string, status: 'done' | 'blocked') {
    if (busy) return
    setBusy(true); setError(''); setMessage('')
    try {
      await request({
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status, blocker }),
      })
      setBlockedTask(null); setBlocker('')
      setMessage(status === 'done' ? 'Отгрузка отмечена.' : 'Блокер сохранён.')
      setRetry(v => v + 1)
    } catch (e) { setError(e instanceof Error ? e.message : 'Не сохранилось') } finally { setBusy(false) }
  }

  const today = queue?.today ?? ''
  const tomorrow = queue?.tomorrow ?? ''
  const groups = queue ? [
    { label: 'Просрочено', tasks: queue.tasks.filter(t => t.due_on < today) },
    { label: 'Сегодня', tasks: queue.tasks.filter(t => t.due_on === today) },
    { label: 'Завтра', tasks: queue.tasks.filter(t => t.due_on === tomorrow) },
    { label: 'Позже', tasks: queue.tasks.filter(t => t.due_on > tomorrow) },
  ] : []

  return (
    <main className="mx-auto max-w-3xl space-y-4 p-4 pb-20 text-[#111110]">
      <Link href="/production-app/shipping" className="inline-flex min-h-9 items-center text-[13px] text-[#005bbb] underline">← Отгрузка</Link>
      <h1 className="text-xl font-bold">Сервисные отгрузки</h1>
      <p className="text-sm text-[#55554f]">Комплектующие и замены по закрытым сделкам. Обычная продажа остаётся закрытой.</p>
      {message && <p role="status" className="text-sm font-medium text-green-800">{message}</p>}
      {error && <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
        {error} <button type="button" className="underline" onClick={() => { setError(''); setRetry(v => v + 1) }}>Обновить список</button>
      </div>}
      {!queue && !error && <p role="status" className="text-sm">Загрузка…</p>}

      {queue?.canCreate && (
        <details className="rounded-xl border border-[#e4e4e0] bg-white p-3">
          <summary className="min-h-9 cursor-pointer font-semibold">Назначить отгрузку</summary>
          <form onSubmit={create} className="mt-2 space-y-3">
            <label className="block text-sm">ID сделки (цифры в адресе карточки)<input className={field} name="deal_id" type="number" step={1} min={1} required /></label>
            <label className="block text-sm">Исполнитель<select className={field} name="assignee_id" required defaultValue=""><option value="" disabled>Выберите сотрудника</option>
              {queue.staff.map(u => <option value={u.id} key={u.id}>{u.name}</option>)}
            </select></label>
            <label className="block text-sm">Дата отгрузки<input className={field} name="due_on" type="date" defaultValue={today} required /></label>
            <label className="block text-sm">Контакт получателя (имя и телефон)<input className={field} name="contact" autoComplete="off" maxLength={200} required /></label>
            <label className="block text-sm">Адрес<input className={field} name="address" autoComplete="off" maxLength={350} required /></label>
            {lines.map((i, index) => <fieldset key={i} className="grid grid-cols-[1fr_5.5rem] gap-2">
              <legend className="text-sm font-medium">Позиция {index + 1}</legend>
              <label className="text-sm">Название, цвет, артикул<input className={field} name={'item-' + i} placeholder="Магнит чёрный, арт. …" maxLength={150} required /></label>
              <label className="text-sm">Штук<input className={field} name={'qty-' + i} type="number" step={1} min={1} max={10000} defaultValue={1} required /></label>
              {index > 0 && <button type="button" className="min-h-9 text-left text-sm underline" onClick={() => setLines(v => v.filter(k => k !== i))}>Удалить позицию</button>}
            </fieldset>)}
            {lines.length < 10 && <button type="button" className="min-h-9 text-sm underline" onClick={() => { const i = lineId.current++; setLines(v => [...v, i]) }}>+ Позиция</button>}
            <label className="block text-sm">Комментарий для исполнителя (необязательно)<textarea className={field} name="note" maxLength={500} rows={2} /></label>
            <button type="submit" className={action} disabled={busy || !queue.staff.length}>Назначить</button>
            <p className="text-xs text-[#55554f]">Карточку видят владелец и назначенный сотрудник. Клиенту ничего не отправляется.</p>
          </form>
        </details>
      )}

      {queue && !queue.tasks.length && <p className="text-sm text-[#55554f]">Открытых поручений нет.</p>}
      {groups.filter(g => g.tasks.length > 0).map(g => (
        <section key={g.label} className="space-y-2" aria-label={g.label}>
          <h2 className="text-sm font-semibold">{g.label} · {g.tasks.length}</h2>
          {g.tasks.map(t => <article key={t.id} className="space-y-2 rounded-xl border border-[#e4e4e0] bg-white p-3 text-sm">
            <h3 className="font-semibold">{orderLabel(t)} · {t.due_on}</h3>
            {queue?.canCreate && <p>Исполнитель: {queue.staff.find(u => u.id === t.assignee_id)?.name ?? 'Недоступен'}</p>}
            <p>{itemSummary(t.items)}</p>
            <p>Контакт: {t.contact}</p>
            <p>Адрес: {t.address}</p>
            {t.note && <p>{t.note}</p>}
            {t.blocker && <p className="text-amber-900">Блокер: {t.blocker}</p>}
            {!queue?.canCreate && <div className="flex flex-wrap gap-2">
              <button type="button" className={action} disabled={busy} onClick={() => void mark(t.id, 'done')}>Отгружено</button>
              <button type="button" className="min-h-11 rounded-lg border px-3 text-sm" disabled={busy}
                onClick={() => { setBlockedTask(t.id); setBlocker(t.blocker ?? '') }}>Указать блокер</button>
            </div>}
            {blockedTask === t.id && <form className="space-y-2" onSubmit={e => { e.preventDefault(); void mark(t.id, 'blocked') }}>
              <label className="block">Что мешает?<textarea className={field} value={blocker} onChange={e => setBlocker(e.target.value)} minLength={3} maxLength={350} required /></label>
              <button type="submit" className={action} disabled={busy}>Сохранить</button>{' '}
              <button type="button" className="min-h-11 px-3" onClick={() => setBlockedTask(null)}>Отмена</button>
            </form>}
          </article>)}
        </section>
      ))}
      {!!queue?.done.length && <details className="rounded-xl border border-[#e4e4e0] bg-white p-3 text-sm">
        <summary className="min-h-9 cursor-pointer font-semibold">Недавно отгружено</summary>
        <ul className="space-y-2">{queue.done.map(t => <li key={t.id}>{orderLabel(t)} · {itemSummary(t.items)}</li>)}</ul>
      </details>}
    </main>
  )
}
