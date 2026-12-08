'use client'

// Рабочий стол агента «Рекомендации»: что ждёт решения владельца, ручной запуск
// анализа и журнал решений. Живёт в карточке агента /admin/agents/recommendations —
// раньше это был отдельный экран AI Control Center.

import { useEffect, useState } from 'react'
import { PERSPECTIVES, REC_STATUS_LABEL, changeText, factLine, type Recommendation, type RecStatus } from '@/lib/ai/recommendationTypes'
import SystemFactsEditor from '@/components/admin/SystemFactsEditor'

const PRIORITY_COLOR: Record<string, string> = {
  critical: 'bg-red-100 text-red-700 border border-red-200',
  high:     'bg-orange-100 text-orange-700 border border-orange-200',
  medium:   'bg-amber-100 text-amber-700 border border-amber-200',
  low:      'bg-blue-100 text-blue-700 border border-blue-200',
}
const PRIORITY_LABEL: Record<string, string> = {
  critical: 'Критично', high: 'Высокий', medium: 'Средний', low: 'Низкий',
}

// ── RecommendationCard ────────────────────────────────────────────────────────

// Каждая рекомендация ждёт решения владельца: в работу, в архив или убрать.
// Взятая в работу закрывается «Сделано» с записью, что получилось.
function RecommendationCard({
  rec, onDecide,
}: {
  rec: Recommendation
  onDecide: (id: string, status: RecStatus, resultNote?: string) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [closing, setClosing] = useState(false)
  const [note, setNote] = useState('')
  const decide = async (status: RecStatus, resultNote?: string) => {
    setBusy(true)
    try { await onDecide(rec.id, status, resultNote) } finally { setBusy(false); setClosing(false) }
  }
  const btn = 'px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-colors disabled:opacity-40'

  return (
    <div className={`rounded-xl border border-[#e8e8e5] overflow-hidden ${rec.status === 'archived' ? 'opacity-70' : ''}`}>
      <div className="px-5 py-3 bg-white flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${PRIORITY_COLOR[rec.priority]}`}>{PRIORITY_LABEL[rec.priority]}</span>
            {rec.category && <span className="text-[10px] text-[#9a9a95] bg-[#f4f3f1] px-2 py-0.5 rounded-full">{rec.category}</span>}
            {rec.perspective && <span className="text-[10px] text-violet-600 bg-violet-50 px-2 py-0.5 rounded-full">{PERSPECTIVES.find(p => p.id === rec.perspective)?.label ?? rec.perspective}</span>}
          </div>
          <p className="text-[13px] font-semibold text-[#1a1a18]">{rec.title}</p>
        </div>
        <span className="text-[10px] text-[#9a9a95] flex-shrink-0 mt-1 text-right">
          {REC_STATUS_LABEL[rec.status]}<br />{new Date(rec.created_at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}
        </span>
      </div>
      <div className="px-5 pb-4 bg-white space-y-2">
        {rec.problem && <div><p className="text-[10px] font-semibold text-[#9a9a95] uppercase tracking-wide mb-0.5">Проблема</p><p className="text-[12px] text-[#3a3a38]">{rec.problem}</p></div>}
        {rec.impact && <div><p className="text-[10px] font-semibold text-[#9a9a95] uppercase tracking-wide mb-0.5">Чем это стоит</p><p className="text-[12px] text-[#3a3a38]">{rec.impact}</p></div>}
        {rec.action && <div><p className="text-[10px] font-semibold text-[#9a9a95] uppercase tracking-wide mb-0.5">Что сделать</p><p className="text-[12px] text-[#3a3a38]">{rec.action}</p></div>}
        {rec.metric && <div className="rounded-lg bg-emerald-50 border border-emerald-100 px-3 py-2"><p className="text-[11px] text-emerald-800"><b>Результат:</b> {rec.metric}</p></div>}
        {rec.evidence && rec.evidence.facts.length > 0 && (
          <div className="rounded-lg border border-[#e8e8e5] px-3 py-2">
            <p className="text-[10px] font-semibold text-[#9a9a95] uppercase tracking-wide mb-1">Цифры, на которых держится вывод</p>
            <ul className="space-y-0.5">
              {rec.evidence.facts.map(f => (
                <li key={f.id} className="text-[11px] text-[#3a3a38]">{factLine(f)} <span className="text-[#9a9a95]">· {f.source}</span>{f.id === rec.evidence?.check && <span className="text-emerald-700"> · сверим через месяц</span>}</li>
              ))}
            </ul>
            {rec.evidence.unverified.length > 0 && <p className="text-[11px] text-amber-700 mt-1">В тексте есть числа не из данных: {rec.evidence.unverified.join(', ')} — проверьте, прежде чем опираться.</p>}
          </div>
        )}
        {rec.status === 'done' && (
          <div className="rounded-lg bg-[#f5f5f3] px-3 py-2">
            <p className="text-[11px] text-[#3a3a38]"><b>Сделано{rec.done_at ? ` ${new Date(rec.done_at).toLocaleDateString('ru-RU')}` : ''}.</b> {rec.result_note ?? 'Итог не записан'}</p>
            {rec.recheck ? (
              <ul className="mt-1 space-y-0.5">
                <li className="text-[10px] font-semibold text-[#9a9a95] uppercase tracking-wide">Сверка {new Date(rec.recheck.at).toLocaleDateString('ru-RU')}</li>
                {rec.recheck.items.map(i => <li key={i.id} className="text-[11px] text-[#3a3a38]">{i.label}: {changeText(i)}</li>)}
              </ul>
            ) : rec.evidence?.facts.length ? (
              <p className="text-[11px] text-[#9a9a95] mt-1">Сверка цифр — через 30 дней после «сделано», придёт в Telegram.</p>
            ) : null}
          </div>
        )}
      </div>
      {closing && (
        <div className="px-5 py-3 bg-[#fafaf8] border-t border-[#f0f0ec] space-y-2">
          <textarea id={`rec-note-${rec.id}`} value={note} onChange={e => setNote(e.target.value)} rows={2}
            placeholder="Что получилось — цифрой, если есть: «конверсия в замер 3% → 6%»"
            className="w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[12px] bg-white" />
          <div className="flex gap-2">
            <button disabled={busy} onClick={() => decide('done', note)} className={`${btn} bg-emerald-600 text-white hover:bg-emerald-700`}>Сохранить итог</button>
            <button onClick={() => setClosing(false)} className={`${btn} text-[#6b6b66] hover:bg-[#f0f0ec]`}>Отмена</button>
          </div>
        </div>
      )}
      {!closing && (
        <div className="px-5 py-3 bg-[#fafaf8] border-t border-[#f0f0ec] flex items-center gap-2 flex-wrap">
          {rec.status === 'new' && <>
            <button disabled={busy} onClick={() => decide('in_work')} className={`${btn} bg-[#111110] text-white hover:bg-[#2a2a28]`}>В работу</button>
            <button disabled={busy} onClick={() => decide('archived')} className={`${btn} border border-[#d8d8d4] text-[#4a4a46] hover:bg-[#f0f0ec]`}>В архив</button>
            <button disabled={busy} onClick={() => decide('removed')} className={`${btn} text-[#9a9a95] hover:text-red-600 ml-auto`}>Убрать — не актуально</button>
          </>}
          {rec.status === 'in_work' && <>
            <button disabled={busy} onClick={() => setClosing(true)} className={`${btn} bg-emerald-600 text-white hover:bg-emerald-700`}>Сделано</button>
            <button disabled={busy} onClick={() => decide('archived')} className={`${btn} border border-[#d8d8d4] text-[#4a4a46] hover:bg-[#f0f0ec]`}>В архив</button>
          </>}
          {rec.status === 'archived' && <>
            <button disabled={busy} onClick={() => decide('in_work')} className={`${btn} bg-[#111110] text-white hover:bg-[#2a2a28]`}>Вернуть в работу</button>
            <button disabled={busy} onClick={() => decide('removed')} className={`${btn} text-[#9a9a95] hover:text-red-600 ml-auto`}>Убрать</button>
          </>}
          {rec.status === 'done' && <span className="text-[11px] text-emerald-700 font-medium">✓ Сделано</span>}
        </div>
      )}
    </div>
  )
}


const PRIORITY_ORDER: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 }
const FILTERS: [RecStatus, string][] = [
  ['new', 'Ждут решения'], ['in_work', 'В работе'], ['done', 'Сделано'], ['archived', 'Архив'], ['removed', 'Убранные'],
]

export default function RecommendationsDesk() {
  const [recs, setRecs]               = useState<Recommendation[]>([])
  const [recFilter, setRecFilter]     = useState<RecStatus>('new')
  const [recsError, setRecsError]     = useState('')
  const [perspective, setPerspective] = useState('ceo')
  const [aiLoading, setAiLoading]     = useState(false)
  const [aiNote, setAiNote]           = useState('')
  const [showFacts, setShowFacts]     = useState(false)

  useEffect(() => {
    // Рекомендации — только из базы: localStorage одного браузера и был причиной,
    // почему они «не сохранялись».
    fetch('/api/admin/ai-recommendations')
      .then(async r => {
        const body = await r.json().catch(() => null)
        if (!r.ok) { setRecsError(body?.error ?? 'Не удалось загрузить рекомендации'); return }
        setRecs(body ?? [])
      })
      .catch(() => setRecsError('Не удалось загрузить рекомендации'))
  }, [])

  async function runAnalysis() {
    setAiLoading(true); setAiNote('')
    try {
      const res  = await fetch('/api/admin/ai-recommendations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ perspective }) })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || json.error) { setAiNote(json.error ?? 'Не удалось получить рекомендации'); return }
      const created = (json.created ?? []) as Recommendation[]
      setRecs(prev => [...created, ...prev])
      setRecFilter('new')
      setAiNote(created.length ? `Новых рекомендаций: ${created.length} — они в «Ждут решения»` : 'Новых рекомендаций нет: всё, что AI предложил, уже было в списке')
    } catch (e) { setAiNote(String(e)) }
    finally { setAiLoading(false) }
  }

  async function decideRec(id: string, status: RecStatus, resultNote?: string) {
    const res = await fetch('/api/admin/ai-recommendations', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, status, result_note: resultNote }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok || json.error) { setRecsError(json.error ?? 'Решение не сохранилось'); return }
    setRecsError('')
    setRecs(prev => prev.map(r => r.id === id ? json as Recommendation : r))
  }

  const recCount = (st: RecStatus) => recs.filter(r => r.status === st).length
  const filtered = recs.filter(r => r.status === recFilter)
    .sort((a, b) => (PRIORITY_ORDER[a.priority] ?? 9) - (PRIORITY_ORDER[b.priority] ?? 9) || b.created_at.localeCompare(a.created_at))
  const decisions = recs.filter(r => r.decided_at).sort((a, b) => (b.decided_at ?? '').localeCompare(a.decided_at ?? '')).slice(0, 20)
  const chip = (on: boolean) => `px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${on ? 'bg-[#111110] text-white' : 'bg-[#f4f3f1] text-[#4a4a46] hover:bg-[#ebebe8]'}`

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-[#e8e8e5] p-4">
        <div className="flex items-center gap-2 flex-wrap mb-3">
          {FILTERS.map(([id, label]) => (
            <button key={id} onClick={() => setRecFilter(id)} className={chip(recFilter === id)}>
              {label} <span className="ml-1 text-[10px] opacity-60">{recCount(id)}</span>
            </button>
          ))}
        </div>
        {recsError && <p className="mb-3 text-[12px] text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{recsError}</p>}
        {filtered.length === 0 ? (
          <div className="bg-[#f7f7f4] rounded-xl border border-[#e8e8e5] p-6 text-center">
            <p className="text-[13px] text-[#8a8a85] mb-1">{recFilter === 'new' ? 'Всё разобрано' : 'Пусто'}</p>
            <p className="text-[11px] text-[#b0b0aa]">Новые рекомендации приходят каждый день в 9:00 по Москве, пока разобраны прошлые. Или запросите их ниже.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map(rec => <RecommendationCard key={rec.id} rec={rec} onDecide={decideRec} />)}
          </div>
        )}
      </div>

      <div className="bg-white rounded-xl border border-[#e8e8e5] p-4">
        <p className="text-[11px] font-semibold text-[#9a9a95] uppercase tracking-wide mb-2">Запросить рекомендации сейчас</p>
        <div className="flex flex-wrap gap-2 mb-3">
          {PERSPECTIVES.map(p => (
            <button key={p.id} onClick={() => setPerspective(p.id)} className={chip(perspective === p.id)}>{p.label}</button>
          ))}
        </div>
        <button onClick={runAnalysis} disabled={aiLoading}
          className="h-9 px-4 rounded-lg text-[12px] font-semibold bg-[#111110] text-white hover:bg-[#27272a] disabled:opacity-40">
          {aiLoading ? 'Анализ…' : '▶ Получить рекомендации'}
        </button>
        {aiNote && <p className="mt-2 text-[12px] text-[#4a4a46]">{aiNote}</p>}
        <p className="mt-3 text-[11px] text-[#6b6b66]">
          AI видит только цифры, посчитанные кодом из учёта (продажи, маржа, показатели менеджеров, B2B, Авито-бот), каждую с периодом и источником.
          Рекомендация без опоры на эти цифры не сохраняется; число в тексте, которого нет в данных, помечено.
        </p>
        <button onClick={() => setShowFacts(v => !v)} className="mt-2 text-[11px] text-[#6b6b66] underline">
          {showFacts ? 'Скрыть факты о компании' : 'Факты о компании, которые видит AI'}
        </button>
        {showFacts && <div className="mt-3"><SystemFactsEditor /></div>}
      </div>

      {decisions.length > 0 && (
        <div className="bg-white rounded-xl border border-[#e8e8e5] p-4">
          <p className="text-[11px] font-semibold text-[#9a9a95] uppercase tracking-wide mb-2">Последние решения</p>
          <div className="divide-y divide-[#f5f5f3]">
            {decisions.map(r => (
              <div key={r.id} className="py-2 flex items-start gap-3">
                <span className="text-[10px] text-[#9a9a95] w-[72px] flex-shrink-0">
                  {new Date(r.decided_at!).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', day: 'numeric', month: 'short' })}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-[12px] text-[#2a2a28]">{r.title}</p>
                  <p className="text-[11px] text-[#6a6a65]">{REC_STATUS_LABEL[r.status]}{r.decided_by ? ` · ${r.decided_by}` : ''}{r.result_note ? ` · ${r.result_note}` : ''}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
