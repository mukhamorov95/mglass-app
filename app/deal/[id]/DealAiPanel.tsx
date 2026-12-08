'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Bar } from '@/app/crm/CrmUi'

// Правая колонка карточки сделки в CRM: что обсудили с клиентом, где мы, что дальше (ИИ-сводка
// по всей переписке и звонкам, та же, что во «Входящих»). Пишется только по нажатию — платный
// вызов модели; хранится и показывается сразу. Денег в тексте нет: суммы — в левой колонке.

type Summary = { who: string; wants: string; stage: string; nextStep: string; risks: string[] }
type State = { summary: Summary | null; createdAt: string | null; eventsUsed: number | null; stale: boolean }

const fmt = (s: string) => new Date(s).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export default function DealAiPanel({ contactId, stage }: { contactId: number | null | undefined; stage: string | null }) {
  const [st, setSt] = useState<State | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    if (!contactId) return
    fetch(`/api/crm/inbox/${contactId}/summary`, { cache: 'no-store' })
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? String(r.status)); setErr(null); setSt(j as State) })
      .catch(e => setErr(e instanceof Error ? e.message : String(e)))
  }, [contactId])
  useEffect(() => { load() }, [load])

  const write = () => {
    if (!contactId) return
    setBusy(true); setErr(null)
    fetch(`/api/crm/inbox/${contactId}/summary`, { method: 'POST' })
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? String(r.status)); setSt(j as State) })
      .catch(e => setErr(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false))
  }

  const s = st?.summary
  return (
    <div className="space-y-3">
      <div className="rounded-[14px] bg-[var(--mg-surface)] px-4 py-3 shadow-[var(--mg-shadowCard)]">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[.4px] text-[var(--mg-label3)]">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="url(#ai)" strokeWidth="1.6" strokeLinejoin="round"><defs><linearGradient id="ai" x1="0" y1="0" x2="1" y2="1"><stop stopColor="var(--mg-ai1)" /><stop offset="1" stopColor="var(--mg-ai2)" /></linearGradient></defs><path d="M8 1.5l1.6 4.4L14 7.5l-4.4 1.6L8 13.5 6.4 9.1 2 7.5l4.4-1.6z" /></svg>
          ИИ по клиенту
        </div>

        {contactId === undefined && <div role="status" aria-label="Загружаю" className="mt-2 space-y-1.5"><Bar w="80%" h={10} /><Bar w="60%" h={10} /></div>}
        {contactId === null && <p className="mt-2 text-[12.5px] text-[var(--mg-label3)]">Переписки и звонков с этим номером пока нет — сводке не из чего собраться.</p>}

        {contactId && !st && !err && <div role="status" aria-label="Загружаю" className="mt-2 space-y-1.5"><Bar w="80%" h={10} /><Bar w="60%" h={10} /></div>}
        {err && <p className="mt-2 text-[12px] text-[var(--mg-red)]">Сводка не загрузилась: {err}</p>}

        {contactId && st && (
          <>
            {s ? (
              <dl className="mt-2 space-y-2 text-[13px]">
                <div><dt className="text-[11px] text-[var(--mg-label3)]">Что обсудили</dt><dd>{s.wants || 'не сказано'}</dd></div>
                <div><dt className="text-[11px] text-[var(--mg-label3)]">Кто клиент</dt><dd>{s.who || 'не сказано'}</dd></div>
                <div><dt className="text-[11px] text-[var(--mg-label3)]">Где сейчас</dt><dd>{s.stage || 'не сказано'}</dd></div>
                <div className="rounded-[10px] bg-[var(--mg-blueBg)] px-2.5 py-2"><dt className="text-[11px] text-[var(--mg-blue)]">Совет: что сделать дальше</dt><dd className="font-medium">{s.nextStep || '—'}</dd></div>
                {s.risks.length > 0 && <div><dt className="text-[11px] text-[var(--mg-label3)]">Риски</dt><dd className="text-[var(--mg-orange)]">{s.risks.join(' · ')}</dd></div>}
              </dl>
            ) : (
              <p className="mt-2 text-[12.5px] text-[var(--mg-label2)]">Сводки ещё нет. ИИ прочитает всю переписку и звонки и скажет, что обсудили, на каком мы этапе и что сделать дальше.</p>
            )}
            <div className="mt-2.5 flex items-center gap-2">
              <button onClick={write} disabled={busy} title="Платный вызов модели"
                className="h-7 rounded-[8px] border border-[var(--mg-separator)] px-2.5 text-[12.5px] text-[var(--mg-label)] hover:bg-[var(--mg-fill2)] disabled:opacity-50">
                {busy ? 'Пишу…' : s ? (st.stale ? 'Обновить — есть новое' : 'Написать заново') : 'Написать сводку'}
              </button>
              {st.createdAt && <span className="text-[11px] text-[var(--mg-label3)]">{fmt(st.createdAt)} · {st.eventsUsed} событий</span>}
            </div>
          </>
        )}
      </div>

      <div className="rounded-[14px] bg-[var(--mg-surface)] px-4 py-3 text-[13px] shadow-[var(--mg-shadowCard)]">
        <div className="text-[11px] font-semibold uppercase tracking-[.4px] text-[var(--mg-label3)]">Сейчас по сделке</div>
        <div className="mt-1.5"><span className="text-[var(--mg-label3)]">Этап: </span>{stage || '—'}</div>
        {contactId && <Link href={`/crm/inbox?c=${contactId}`} className="mt-2 inline-block text-[12.5px] text-[var(--mg-blue)] hover:underline">Вся переписка во «Входящих» →</Link>}
      </div>
    </div>
  )
}
