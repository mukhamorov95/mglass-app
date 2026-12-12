'use client'

import { useCallback, useEffect, useId, useState } from 'react'
import { fmtDue, kindLabel, nextTask, parseMoscowDateTimeInput, quickDue, toMoscowDateTimeInput, type DealTask } from '@/lib/crm/dealTasks'
import { defaultNextStep, NextStepPicker, type NextStepValue } from '@/app/crm/NextStepPicker'
import { Bar, LoadFail } from '@/app/crm/CrmUi'
import { loadJson } from '@/lib/toast'

// CRM 10.1: «Следующий шаг» сделки. У открытой сделки всегда есть дело с датой;
// выполнил — записал результат и сразу назначил, что дальше.
export default function DealTasks({ dealId, closed, onChanged, startMode = 'view', doneCollapsed = false }: {
  dealId: number; closed: boolean; onChanged: () => void; startMode?: 'view' | 'done' | 'plan'; doneCollapsed?: boolean
}) {
  const [tasks, setTasks] = useState<DealTask[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [mode, setMode] = useState<'view' | 'done' | 'plan' | 'reschedule'>(startMode)
  const [customDue, setCustomDue] = useState('')
  const customDueId = useId()
  const [result, setResult] = useState('')
  const [next, setNext] = useState<NextStepValue>(defaultNextStep)
  const [busy, setBusy] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  const load = useCallback(() =>
    loadJson<{ tasks: DealTask[] }>(`/api/crm/deals/${dealId}/tasks`, { cache: 'no-store' })
      .then(r => { if (r.error !== null) { setErr(r.error); return } setTasks(r.data.tasks); setErr(null); setNow(Date.now()) }), [dealId])
  useEffect(() => { load() }, [load])

  const call = async (url: string, method: string, body: unknown) => {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.error ?? `Ошибка ${r.status}`)
  }
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setErr(null)
    try { await fn(); setMode('view'); setResult(''); setNext(defaultNextStep()); await load(); onChanged() }
    catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }

  const current = tasks ? nextTask(tasks) : null
  const done = (tasks ?? []).filter(t => t.done_at).sort((a, b) => (b.done_at ?? '').localeCompare(a.done_at ?? ''))
  const late = current && Date.parse(current.due_at) < now

  const completeAndPlan = (withNext: boolean) => run(async () => {
    if (current) await call(`/api/crm/tasks/${current.id}`, 'PATCH', { done: true, result })
    if (withNext) await call(`/api/crm/deals/${dealId}/tasks`, 'POST', next)
  })

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[12px] font-semibold uppercase tracking-wider text-[var(--mg-label3)]">Следующий шаг</p>
        {current && mode === 'view' && (
          <button disabled={busy} onClick={() => setMode('plan')} className="text-[12px] text-[var(--mg-label2)] hover:text-[var(--mg-label)]">+ ещё дело</button>
        )}
      </div>

      {tasks === null && !err && <div role="status" aria-label="Загружаю" className="space-y-2 py-1"><Bar w="55%" h={12} /><Bar w="35%" h={9} /></div>}
      {tasks === null && err && <LoadFail title="Дела не загрузились" reason={err} onRetry={() => { setErr(null); load() }} />}

      {tasks && !current && mode === 'view' && !closed && (
        <div className="rounded-lg border border-[var(--mg-redBg)] bg-[var(--mg-redBg)] px-3 py-2 text-[13px] text-[var(--mg-red)]">
          У сделки нет следующего шага — она «заснёт».{' '}
          <button onClick={() => setMode('plan')} className="font-semibold underline">Запланировать</button>
        </div>
      )}

      {current && (mode === 'view' || mode === 'reschedule') && (
        <div className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 ${late ? 'border-[var(--mg-redBg)] bg-[var(--mg-redBg)]' : 'border-[var(--mg-separator)] bg-[var(--mg-surface2)]'}`}>
          <div className="min-w-[170px] flex-1">
            <p className="text-[14px] font-medium text-[var(--mg-label)]">{current.title}</p>
            <p className={`text-[12px] ${late ? 'text-[var(--mg-red)]' : 'text-[var(--mg-label2)]'}`}>
              {late ? 'просрочено · ' : ''}{fmtDue(current.due_at, now)}{current.assignee_name ? ` · ${current.assignee_name}` : ''}
            </p>
          </div>
          {mode === 'view' && <>
            <button type="button" disabled={busy} onClick={() => setMode('done')} className="rounded-lg bg-[var(--mg-tint)] px-3 py-1.5 text-[13px] font-semibold text-[var(--mg-onTint)] disabled:opacity-40">Выполнено</button>
            <select aria-label="Перенести следующий шаг" value="" disabled={busy} onChange={e => {
              const at = e.target.value
              if (at === 'custom') {
                setErr(null)
                setCustomDue(toMoscowDateTimeInput(current.due_at))
                setMode('reschedule')
              } else if (at) {
                run(() => call(`/api/crm/tasks/${current.id}`, 'PATCH', { due_at: at }))
              }
            }} className="h-8 rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)] px-2 text-[13px]">
              <option value="">Перенести…</option>
              {quickDue(now).map(q => <option key={q.label} value={q.at}>{q.label}</option>)}
              <option value="custom">Выбрать дату и время…</option>
            </select>
          </>}
        </div>
      )}

      {mode === 'reschedule' && current && (
        <form className="space-y-2 rounded-lg border border-[var(--mg-separator)] px-3 py-3" onSubmit={e => {
          e.preventDefault()
          if (busy) return
          const due = parseMoscowDateTimeInput(customDue)
          if (!due.ok) { setErr(due.error); return }
          run(() => call(`/api/crm/tasks/${current.id}`, 'PATCH', { due_at: due.at }))
        }}>
          <label htmlFor={customDueId} className="block text-[13px] font-medium">Дата и время (МСК)</label>
          <input id={customDueId} type="datetime-local" autoFocus required value={customDue} disabled={busy}
            onChange={e => { setCustomDue(e.target.value); setErr(null) }}
            className="min-h-11 w-full min-w-0 max-w-full rounded-lg border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-2 text-[16px] sm:text-[13px]" />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-[var(--mg-tint)] px-3 py-1.5 text-[13px] font-semibold text-[var(--mg-onTint)] disabled:opacity-40">{busy ? 'Сохраняю…' : 'Перенести'}</button>
            <button type="button" disabled={busy} onClick={() => { setErr(null); setMode('view') }} className="min-h-11 px-2 text-[13px] text-[var(--mg-label3)]">Отмена</button>
          </div>
        </form>
      )}

      {mode === 'done' && current && (
        <div className="space-y-2 rounded-lg border border-[var(--mg-separator)] px-3 py-3">
          <p className="text-[13px] font-medium">«{current.title}» — чем закончилось?</p>
          <textarea autoFocus value={result} onChange={e => setResult(e.target.value)} rows={2} placeholder="Например: дозвонился, ждёт расчёт до пятницы"
            className="w-full resize-y rounded-lg border border-[var(--mg-separator)] px-3 py-2 text-[13px] outline-none focus:border-[var(--mg-label)]" />
          {!closed && <>
            <p className="text-[13px] font-medium">Что дальше?</p>
            <NextStepPicker value={next} onChange={setNext} />
          </>}
          <div className="flex flex-wrap gap-2">
            {!closed && <button disabled={busy} onClick={() => completeAndPlan(true)} className="rounded-lg bg-[var(--mg-tint)] px-3 py-1.5 text-[13px] font-semibold text-[var(--mg-onTint)] disabled:opacity-40">Сохранить и запланировать</button>}
            <button disabled={busy} onClick={() => completeAndPlan(false)} className="rounded-lg border border-[var(--mg-separator)] px-3 py-1.5 text-[13px] text-[var(--mg-label2)] disabled:opacity-40">{closed ? 'Сохранить' : 'Без следующего шага'}</button>
            <button disabled={busy} onClick={() => setMode('view')} className="px-2 text-[13px] text-[var(--mg-label3)]">Отмена</button>
          </div>
        </div>
      )}

      {mode === 'plan' && (
        <div className="space-y-2 rounded-lg border border-[var(--mg-separator)] px-3 py-3">
          <NextStepPicker value={next} onChange={setNext} />
          <div className="flex gap-2">
            <button disabled={busy} onClick={() => run(() => call(`/api/crm/deals/${dealId}/tasks`, 'POST', next))}
              className="rounded-lg bg-[var(--mg-tint)] px-3 py-1.5 text-[13px] font-semibold text-[var(--mg-onTint)] disabled:opacity-40">Запланировать</button>
            <button disabled={busy} onClick={() => setMode('view')} className="px-2 text-[13px] text-[var(--mg-label3)]">Отмена</button>
          </div>
        </div>
      )}

      {err && tasks !== null && <p role="alert" className="text-[12.5px] text-[var(--mg-red)]">{err}</p>}

      {/* В CRM «что уже сделано» свёрнуто списком под кнопкой — на виду только следующий шаг. */}
      {done.length > 0 && doneCollapsed && (
        <button onClick={() => setShowAll(v => !v)} className="flex w-full items-center justify-between rounded-lg bg-[var(--mg-fill2)] px-2.5 py-1.5 text-[12.5px] text-[var(--mg-label2)] hover:bg-[var(--mg-fill)]">
          <span><span className="text-[var(--mg-green)]">✓</span> Что уже сделано · {done.length}</span><span>{showAll ? '▾' : '▸'}</span>
        </button>
      )}
      {done.length > 0 && (!doneCollapsed || showAll) && (
        <div className="divide-y divide-[var(--mg-separator)]">
          {(showAll ? done : done.slice(0, 3)).map(t => (
            <div key={t.id} className="py-1.5 text-[12.5px]">
              <span className="text-[var(--mg-green)]">✓</span> <span className="text-[var(--mg-label)]">{t.title || kindLabel(t.kind)}</span>
              <span className="text-[var(--mg-label3)]"> · {fmtDue(t.done_at!, now)}</span>
              {t.result && <p className="whitespace-pre-wrap pl-4 text-[var(--mg-label2)]">{t.result}</p>}
            </div>
          ))}
          {!doneCollapsed && done.length > 3 && !showAll && <button onClick={() => setShowAll(true)} className="pt-1.5 text-[12px] text-[var(--mg-label3)]">ещё {done.length - 3}</button>}
        </div>
      )}
    </div>
  )
}
