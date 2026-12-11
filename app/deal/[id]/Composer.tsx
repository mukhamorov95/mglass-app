'use client'

// Строка ввода внизу чата карточки: примечание (видят только свои) или сообщение клиенту в мессенджер.
// Предпочитаемый канал — откуда клиент писал последним; он подсвечен.
// Отправка клиенту из CRM выключена до переезда с amo (решение владельца) — пока ответ идёт из Wazzup/amo.
import { useRef, useState } from 'react'
import Dictation from '@/app/crm/Dictation'
import { toast } from '@/lib/toast'

export type ComposeChannel = 'note' | 'whatsapp' | 'telegram' | 'max' | 'avito'

const CHANNELS: { id: Exclude<ComposeChannel, 'note'>; label: string; short: string; color: string }[] = [
  { id: 'whatsapp', label: 'WhatsApp', short: 'WA', color: '#25d366' },
  { id: 'telegram', label: 'Telegram', short: 'TG', color: '#229ed9' },
  { id: 'max', label: 'MAX', short: 'MAX', color: '#7b5cff' },
  { id: 'avito', label: 'Авито', short: 'Av', color: '#00aaff' },
]

export default function Composer({ dealId, phone, maxEnabled, onSent, channel, setChannel, preferred, noteText, setNoteText, noteBusy, addNote }: {
  dealId: number; phone: string; maxEnabled: boolean; onSent: () => void
  channel: ComposeChannel; setChannel: (c: ComposeChannel) => void; preferred: string | null
  noteText: string; setNoteText: (v: string) => void; noteBusy: boolean; addNote: () => void
}) {
  const [drafts, setDrafts] = useState<Partial<Record<ComposeChannel, string>>>({})
  const draft = drafts[channel] ?? ''
  const direct = channel === 'max' && maxEnabled
  const [sending, setSending] = useState(false)
  const lock = useRef(false)
  const attempt = useRef({ text: '', id: '' })
  async function sendMax() {
    if (lock.current || !direct || !draft.trim()) return
    lock.current = true
    setSending(true)
    try {
      if (attempt.current.text !== draft) attempt.current = { text: draft, id: crypto.randomUUID() }
      const res = await fetch(`/api/crm/deals/${dealId}/max`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: draft, phone, requestId: attempt.current.id }) })
      const data = await res.json()
      if (!res.ok || !data.ok) throw new Error(data.error || 'Проверьте статус сообщения в MAX')
      setDrafts(prev => ({ ...prev, max: prev.max === draft ? '' : prev.max }))
      attempt.current = { text: '', id: '' }
      onSent()
      toast.success('MAX принял сообщение')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Проверьте статус сообщения в MAX') }
    finally { lock.current = false; setSending(false) }
  }
  const isNote = channel === 'note'
  const ch = CHANNELS.find(c => c.id === channel)
  const pref = CHANNELS.find(c => c.id === preferred)
  return (
    <div className="rounded-[14px] bg-[var(--mg-surface)] px-3.5 py-3 shadow-[var(--mg-shadowCard)]">
      <div className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
        <button onClick={() => setChannel('note')}
          className={`h-7 rounded-[8px] px-2.5 ${isNote ? 'bg-[var(--mg-orangeBg)] font-medium text-[var(--mg-orange)]' : 'text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)]'}`}>Примечание</button>
        <span className="mx-1 h-4 w-px bg-[var(--mg-separator)]" />
        {CHANNELS.map(c => {
          const on = channel === c.id
          const isPref = preferred === c.id
          return (
            <button key={c.id} onClick={() => setChannel(c.id)} title={isPref ? `${c.label} — клиент пишет сюда` : c.label}
              className={`relative flex h-7 items-center gap-1.5 rounded-[8px] px-2 ${on ? 'bg-[var(--mg-fill)] font-medium' : 'text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)]'}`}>
              <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[9px] font-bold text-white" style={{ background: c.color }}>{c.short}</span>
              {c.label}
              {isPref && <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[var(--mg-green)] ring-2 ring-[var(--mg-surface)]" />}
            </button>
          )
        })}
        {pref && <span className="ml-auto text-[11.5px] text-[var(--mg-label3)]">клиент пишет в {pref.label}</span>}
      </div>

      <div className="mt-2 flex items-end gap-2">
        <textarea disabled={direct && sending} value={isNote ? noteText : draft} onChange={e => {
          const value = e.target.value
          if (isNote) setNoteText(value)
          else setDrafts(prev => ({ ...prev, [channel]: value }))
        }} rows={2}
          onKeyDown={e => { if (isNote && e.key === 'Enter' && (e.metaKey || e.ctrlKey) && noteText.trim() && !noteBusy) addNote() }}
          placeholder={isNote ? 'Примечание: о чём договорились, что обещали, что мешает купить (⌘↵ — записать)' : `Сообщение в ${ch?.label}`}
          className="min-h-[44px] flex-1 resize-y rounded-[10px] border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-3 py-2 text-[13px] outline-none focus:border-[var(--mg-tint)] disabled:opacity-50" />
        {!isNote && !(direct && sending) && <Dictation key={channel} onText={text => setDrafts(prev => ({
          ...prev, [channel]: [prev[channel]?.trimEnd(), text].filter(Boolean).join(' '),
        }))} />}
        {isNote ? (
          <button onClick={addNote} disabled={noteBusy || !noteText.trim()}
            className="h-9 rounded-[10px] bg-[var(--mg-tint)] px-4 text-[13px] font-semibold text-[var(--mg-onTint)] hover:opacity-90 disabled:opacity-40">{noteBusy ? '…' : 'Записать'}</button>
        ) : direct ? (
          <button onClick={sendMax} disabled={sending || !draft.trim() || !phone || draft.length > 4000}
            className="h-9 rounded-[10px] bg-[var(--mg-tint)] px-4 text-[13px] font-semibold text-[var(--mg-onTint)] disabled:opacity-40">{sending ? 'Отправляем…' : 'Отправить'}</button>
        ) : (
          <button disabled={!draft.trim()} onClick={async () => {
            try { await navigator.clipboard.writeText(draft); toast.success('Текст скопирован') }
            catch { toast.error('Выделите и скопируйте текст вручную') }
          }} className="h-9 rounded-[10px] bg-[var(--mg-tint)] px-4 text-[13px] font-semibold text-[var(--mg-onTint)] disabled:opacity-40">Скопировать</button>
        )}
      </div>
      {direct && <p className="mt-1.5 text-[11.5px] text-[var(--mg-label2)]">MAX · {phone || 'Добавьте телефон в карточке'}</p>}
      {!isNote && !direct && (
        <p className="mt-1.5 text-[11.5px] text-[var(--mg-label3)]">Отправка из CRM включится при переезде с amo — пока ответьте клиенту в Wazzup, переписка появится в ленте сама.</p>
      )}
    </div>
  )
}
