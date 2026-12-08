'use client'

// ФП Ф4б: «Мои заявки» — любой сотрудник просит деньги, руководитель согласует.
// Дальше заявку ведёт финотдел (Бухгалтерия → Заявки, Комитет). Сервер —
// /api/finplan/my-requests.

import { useCallback, useEffect, useState } from 'react'
import { stageText } from '@/lib/finplan/intake'

type Req = {
  id: number; unit: string; fund_id: number | null; amount: number; approved_amount: number | null
  counterparty: string | null; method: string; comment: string | null; desired_date: string | null
  justification: string | null; delay_impact: string | null; status: string; week_end: string | null
  decision: string | null; closed_at: string | null; created_by_name: string | null; created_at: string
  approver_name: string | null; manager_comment: string | null
}
type Person = { id: string; name: string; role: string }
type Data = { me: { id: string; role: string; name: string }; mine: Req[]; toApprove: Req[]; approvers: Person[] }

const RUB = (n: number) => Number(n).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₽'
const DD = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`
const SELF = ['admin', 'ceo', 'cfo']
const TONE: Record<string, string> = {
  manager: 'bg-amber-100 text-amber-800', pending: 'bg-blue-100 text-blue-800', approved: 'bg-emerald-100 text-emerald-800',
  paid: 'bg-emerald-100 text-emerald-800', rejected: 'bg-red-100 text-red-700', cancelled: 'bg-[#f0f0ec] text-[#6b6b66]',
  rework: 'bg-purple-100 text-purple-800', postponed: 'bg-[#f0f0ec] text-[#6b6b66]',
}
const empty = { unit: 'ooo', amount: '', counterparty: '', justification: '', delay_impact: '', desired_date: '', comment: '', method: 'Безнал', approver_id: '' }

async function post(body: Record<string, unknown>) {
  const r = await fetch('/api/finplan/my-requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || `ошибка ${r.status}`)
  return j
}

function Card({ r, children }: { r: Req; children?: React.ReactNode }) {
  return (
    <div className="px-4 py-3 border-t border-[#f0f0ee] first:border-t-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 text-[13px]">
          <p className="text-[#111110]"><span className="font-mono font-semibold">{RUB(r.amount)}</span>{r.counterparty && <> → {r.counterparty}</>}</p>
          <p className="text-[12px] text-[#4b4b47] mt-0.5">{r.justification}{r.delay_impact && <span className="text-[#9a9a95]"> · если отложить: {r.delay_impact}</span>}</p>
          <p className="text-[11px] text-[#9a9a95] mt-0.5">
            #{r.id} · {r.created_by_name} · {DD(r.created_at.slice(0, 10))} · {r.unit === 'ip' ? 'ИП' : 'ООО'} · {r.method}
            {r.desired_date && ` · оплатить до ${DD(r.desired_date)}`}
            {r.approved_amount != null && r.status !== 'manager' && ` · одобрено ${RUB(r.approved_amount)}`}
          </p>
        </div>
        <span className={`shrink-0 text-[11px] font-medium px-2 py-0.5 rounded-full max-w-[45%] text-right ${TONE[r.status] ?? TONE.pending}`}>{stageText(r)}</span>
      </div>
      {children}
    </div>
  )
}

export default function MyRequestsPage() {
  const [data, setData] = useState<Data | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [f, setF] = useState(empty)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [reason, setReason] = useState<Record<number, string>>({})

  const load = useCallback(async () => {
    const r = await fetch('/api/finplan/my-requests')
    const j = await r.json().catch(() => ({}))
    if (!r.ok) { setErr(j.error || `ошибка ${r.status}`); return }
    setData(j as Data); setErr(null)
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load() }, [load])

  async function run(body: Record<string, unknown>, ok: string) {
    setBusy(true); setMsg(null)
    try {
      const j = await post(body)
      setMsg(ok + (body.action === 'create' && j.notified === false ? ' (уведомление в Telegram не ушло — у получателя не привязан бот; скажите ему)' : ''))
      if (body.action === 'create') setF(empty)
      await load()
    } catch (e) { setMsg('Не получилось: ' + (e as Error).message) }
    setBusy(false)
  }

  const self = data ? SELF.includes(data.me.role) : false
  const waiting = data?.toApprove.filter(r => r.status === 'manager') ?? []
  const decided = data?.toApprove.filter(r => r.status !== 'manager') ?? []
  const input = 'w-full border border-[#e4e4e0] rounded-lg px-2.5 py-1.5 text-[13px] bg-white'

  return (
    <div className="min-h-screen bg-[#f5f5f3] px-4 py-6">
      <div className="max-w-2xl mx-auto space-y-4">
        <div>
          <h1 className="text-[20px] font-semibold text-[#111110]">Мои заявки на оплату</h1>
          <p className="text-[12px] text-[#9a9a95]">Заявка → руководитель согласует → финотдел → комитет в четверг → оплата в пятницу.</p>
        </div>
        {err && <p className="text-[13px] text-red-600">{err}</p>}
        {msg && <p className="text-[13px] text-[#4b4b47] bg-white border border-[#e4e4e0] rounded-lg px-3 py-2">{msg}</p>}

        {waiting.length > 0 && (
          <section className="bg-white rounded-xl border border-amber-300">
            <p className="px-4 pt-3 pb-1 text-[14px] font-semibold text-[#111110]">Ждут вашего согласования · {waiting.length}</p>
            {waiting.map(r => (
              <Card key={r.id} r={r}>
                <div className="mt-2 flex flex-wrap gap-2 items-center">
                  <button disabled={busy} onClick={() => run({ action: 'decide', id: r.id, ok: true, comment: reason[r.id] ?? '' }, `Заявка #${r.id} согласована — ушла в финотдел`)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[12px] font-semibold disabled:opacity-50">Согласовать</button>
                  <input value={reason[r.id] ?? ''} onChange={e => setReason({ ...reason, [r.id]: e.target.value })} placeholder="комментарий / причина отказа"
                    className="flex-1 min-w-[160px] border border-[#e4e4e0] rounded-lg px-2 py-1.5 text-[12px]" />
                  <button disabled={busy} onClick={() => run({ action: 'decide', id: r.id, ok: false, comment: reason[r.id] ?? '' }, `Заявка #${r.id} отклонена`)}
                    className="px-3 py-1.5 rounded-lg border border-red-200 text-red-600 text-[12px] disabled:opacity-50">Отказать</button>
                </div>
              </Card>
            ))}
          </section>
        )}

        <section className="bg-white rounded-xl border border-[#e4e4e0] p-4 space-y-2">
          <p className="text-[14px] font-semibold text-[#111110]">Новая заявка</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-[11px] text-[#9a9a95]">Сумма, ₽
              <input value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} inputMode="decimal" className={input + ' font-mono'} />
            </label>
            <label className="text-[11px] text-[#9a9a95]">Кому платить
              <input value={f.counterparty} onChange={e => setF({ ...f, counterparty: e.target.value })} placeholder="поставщик, человек" className={input} />
            </label>
          </div>
          <label className="block text-[11px] text-[#9a9a95]">На что и зачем
            <textarea value={f.justification} onChange={e => setF({ ...f, justification: e.target.value })} rows={2} className={input} />
          </label>
          <label className="block text-[11px] text-[#9a9a95]">Что будет, если отложить на неделю
            <input value={f.delay_impact} onChange={e => setF({ ...f, delay_impact: e.target.value })} className={input} />
          </label>
          <div className="grid grid-cols-3 gap-2">
            <label className="text-[11px] text-[#9a9a95]">Оплатить до
              <input type="date" value={f.desired_date} onChange={e => setF({ ...f, desired_date: e.target.value })} className={input} />
            </label>
            <label className="text-[11px] text-[#9a9a95]">Как
              <select value={f.method} onChange={e => setF({ ...f, method: e.target.value })} className={input}>
                <option>Безнал</option><option>Наличные</option><option>Карта</option>
              </select>
            </label>
            <label className="text-[11px] text-[#9a9a95]">Чьи деньги
              <select value={f.unit} onChange={e => setF({ ...f, unit: e.target.value })} className={input}>
                <option value="ooo">ООО · производство</option><option value="ip">ИП · розница</option>
              </select>
            </label>
          </div>
          {!self && (
            <label className="block text-[11px] text-[#9a9a95]">Кто согласует (ваш руководитель)
              <select value={f.approver_id} onChange={e => setF({ ...f, approver_id: e.target.value })} className={input}>
                <option value="">— выберите —</option>
                {data?.approvers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}
          <label className="block text-[11px] text-[#9a9a95]">Комментарий
            <input value={f.comment} onChange={e => setF({ ...f, comment: e.target.value })} placeholder="номер счёта, ссылка на товар" className={input} />
          </label>
          <div className="flex items-center gap-3">
            <button disabled={busy || !data} onClick={() => run({ action: 'create', ...f }, self ? 'Заявка ушла в финотдел' : 'Заявка ушла руководителю на согласование')}
              className="px-4 py-2 rounded-lg bg-[#111110] text-white text-[13px] font-semibold disabled:opacity-50">Отправить</button>
            <p className="text-[11px] text-[#9a9a95]">{self ? 'Вы руководитель — заявка сразу уйдёт в финотдел.' : 'Сначала заявку согласует руководитель.'} Поданные до среды попадают на комитет этой недели.</p>
          </div>
        </section>

        <section className="bg-white rounded-xl border border-[#e4e4e0]">
          <p className="px-4 pt-3 pb-1 text-[14px] font-semibold text-[#111110]">Мои заявки</p>
          {data && data.mine.length === 0 && <p className="px-4 pb-4 text-[13px] text-[#9a9a95]">Заявок пока нет</p>}
          {data?.mine.map(r => (
            <Card key={r.id} r={r}>
              {['manager', 'pending', 'rework'].includes(r.status) && !r.decision && (
                <button disabled={busy} onClick={() => run({ action: 'cancel', id: r.id }, `Заявка #${r.id} отменена`)}
                  className="mt-1.5 text-[11px] px-2 py-1 rounded-md border border-[#e4e4e0] text-[#6b6b66]">Отменить</button>
              )}
            </Card>
          ))}
        </section>

        {decided.length > 0 && (
          <section className="bg-white rounded-xl border border-[#e4e4e0]">
            <p className="px-4 pt-3 pb-1 text-[14px] font-semibold text-[#111110]">Согласованные мной</p>
            {decided.map(r => <Card key={r.id} r={r} />)}
          </section>
        )}
      </div>
    </div>
  )
}
