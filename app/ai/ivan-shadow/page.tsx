'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { SHADOW_VERDICTS, type ShadowVerdict } from '@/lib/avito/shadow'

type Draft = {
  id: number; lead_id: number | null; source: 'avito' | 'chat'; chat_type: string | null; client_text: string; draft: string; manager_reply: string | null
  price_low: number | null; price_high: number | null; needs_human: boolean
  verdict: ShadowVerdict | null; verdict_note: string | null; created_at: string
}
type Stats = { total: number; graded: number; as_is_pct: number | null }

const CHAT_LABEL: Record<string, string> = { whatsapp: 'WhatsApp', telegram: 'Telegram', max: 'MAX' }
const rub = (n: number) => n.toLocaleString('ru-RU') + ' ₽'
const when = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

// Теневой режим Ивана: черновик против ответа менеджера, оценка в один клик.
export default function IvanShadowPage() {
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [stats, setStats] = useState<Stats | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [onlyOpen, setOnlyOpen] = useState(true)
  const [notes, setNotes] = useState<Record<number, string>>({})

  const load = useCallback(async () => {
    const res = await fetch('/api/ai/ivan-shadow')
    const data = await res.json().catch(() => ({}))
    if (!res.ok) { setError(data.error ?? 'Не удалось загрузить'); return }
    setDrafts(data.drafts ?? []); setStats(data.stats ?? null); setError(null)
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- загрузка с сервера при открытии
  useEffect(() => { load() }, [load])

  async function grade(id: number, verdict: ShadowVerdict) {
    setDrafts(ds => ds.map(d => d.id === id ? { ...d, verdict } : d))
    const res = await fetch('/api/ai/ivan-shadow', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, verdict, note: notes[id] }),
    })
    if (!res.ok) { setError('Оценка не сохранилась'); load() } else load()
  }

  const list = onlyOpen ? drafts.filter(d => !d.verdict) : drafts
  return (
    <div style={{ maxWidth: 880, margin: '0 auto', padding: 16 }}>
      <Link href="/ai/knowledge" style={{ fontSize: 13 }}>← База знаний</Link>
      <h1 style={{ fontSize: 22, margin: '8px 0' }}>Иван в тени</h1>
      <p style={{ color: '#6b7280', fontSize: 14, marginTop: 0 }}>
        Иван пишет черновик на сообщения клиентов в Авито и в переписках сделок amoCRM (WhatsApp, Telegram, MAX), клиенту ничего не уходит. Оцените: отправили бы вы этот ответ?
        Цель — 70% «как есть» две недели подряд.
      </p>
      {stats && (
        <div style={{ display: 'flex', gap: 16, fontSize: 14, margin: '12px 0' }}>
          <span>Черновиков: <b>{stats.total}</b></span>
          <span>Оценено: <b>{stats.graded}</b></span>
          <span>«Как есть»: <b>{stats.as_is_pct == null ? '—' : `${stats.as_is_pct}%`}</b></span>
          <label style={{ marginLeft: 'auto' }}><input type="checkbox" checked={onlyOpen} onChange={e => setOnlyOpen(e.target.checked)} /> только без оценки</label>
        </div>
      )}
      {error && <div style={{ color: '#b91c1c', margin: '8px 0' }}>{error}</div>}
      {list.length === 0 && <div style={{ color: '#6b7280', padding: 24, textAlign: 'center' }}>Пока пусто: черновики появятся с новыми сообщениями клиентов.</div>}
      {list.map(d => (
        <div key={d.id} style={{ border: '1px solid #e5e7eb', borderRadius: 10, padding: 12, marginBottom: 10 }}>
          <div style={{ fontSize: 12, color: '#6b7280', display: 'flex', gap: 10 }}>
            <span>{when(d.created_at)}</span>
            {d.lead_id != null
              ? <Link href={`/crm/${d.lead_id}`}>Авито, карточка #{d.lead_id}</Link>
              : <span>сделка amoCRM, {CHAT_LABEL[d.chat_type ?? ''] ?? d.chat_type ?? 'чат'}</span>}
            {d.price_low != null && d.price_high != null && <span>вилка: {rub(d.price_low)} – {rub(d.price_high)}</span>}
            {d.needs_human && <span>Иван передал бы менеджеру</span>}
          </div>
          <div style={{ marginTop: 6 }}><b>Клиент:</b> {d.client_text}</div>
          <div style={{ marginTop: 6, background: '#eff6ff', borderRadius: 8, padding: 8 }}><b>Иван:</b> {d.draft}</div>
          <div style={{ marginTop: 6, background: '#f9fafb', borderRadius: 8, padding: 8, color: d.manager_reply ? undefined : '#9ca3af' }}>
            <b>Менеджер:</b> {d.manager_reply ?? 'ещё не ответил'}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {SHADOW_VERDICTS.map(v => (
              <button key={v.value} onClick={() => grade(d.id, v.value)}
                style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid #d1d5db', cursor: 'pointer',
                  background: d.verdict === v.value ? '#2563eb' : '#fff', color: d.verdict === v.value ? '#fff' : '#111' }}>
                {v.label}
              </button>
            ))}
            <input placeholder="Что не так (необязательно)" value={notes[d.id] ?? d.verdict_note ?? ''}
              onChange={e => setNotes(n => ({ ...n, [d.id]: e.target.value }))}
              style={{ flex: 1, minWidth: 200, padding: '6px 8px', border: '1px solid #d1d5db', borderRadius: 8 }} />
          </div>
        </div>
      ))}
    </div>
  )
}
