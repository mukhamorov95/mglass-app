'use client'

import { useEffect, useRef, useState } from 'react'
import { formatDictation, learnDictationCase, readDictationNames, storeDictationCase } from '@/lib/crm/dictationNames'
import Dictation from '@/app/crm/Dictation'
import { toast } from '@/lib/toast'
import { MAX_REPLY } from '@/lib/crm/reply'

export type ComposeChannel = 'note' | 'whatsapp' | 'telegram' | 'max' | 'avito'

const CHANNELS: { id: Exclude<ComposeChannel, 'note'>; label: string; short: string; color: string }[] = [
  { id: 'whatsapp', label: 'WhatsApp', short: 'WA', color: '#25d366' },
  { id: 'telegram', label: 'Telegram', short: 'TG', color: '#229ed9' },
  { id: 'max', label: 'MAX', short: 'MAX', color: '#7b5cff' },
  { id: 'avito', label: 'Авито', short: 'Av', color: '#00aaff' },
]

export default function Composer({ viewerId, clientName, dealId, phone, maxEnabled, sender, contactId, canReply, channels, onSent, channel, setChannel, preferred, noteText, setNoteText, noteBusy, addNote }: {
  viewerId: string; clientName: string; dealId: number; phone: string; maxEnabled: boolean; sender: string | null
  contactId: number | null | undefined; canReply: boolean; channels: string[]; onSent: () => void
  channel: ComposeChannel; setChannel: (c: ComposeChannel) => void; preferred: string | null
  noteText: string; setNoteText: (v: string) => void; noteBusy: boolean; addNote: () => void
}) {
  const learned = useRef(new Map<string, string>())
  const [lastWord, setLastWord] = useState('')
  useEffect(() => {
    if (!viewerId) return
    const load = () => {
      try {
        learned.current = readDictationNames(localStorage, viewerId)
        setLastWord(Array.from(learned.current.values()).at(-1) ?? '')
      } catch { /* Browser storage can be disabled. */ }
    }
    load()
    window.addEventListener('storage', load)
    return () => window.removeEventListener('storage', load)
  }, [viewerId])
  const [drafts, setDrafts] = useState<Partial<Record<ComposeChannel, string>>>({})
  const [recording, setRecording] = useState(false)
  const [sending, setSending] = useState(false)
  const [status, setStatus] = useState('')
  const draft = drafts[channel] ?? ''
  const isNote = channel === 'note'
  const ch = CHANNELS.find(c => c.id === channel)
  const pref = CHANNELS.find(c => c.id === preferred)
  const hint = channel === 'avito' ? 'Ответьте клиенту в Авито.'
    : sender && canReply ? (phone ? '' : 'Добавьте телефон клиента в карточку.')
    : contactId === undefined ? 'Проверяем контакт…'
    : !contactId || !channels.includes(channel) ? `У сделки нет связанного чата ${ch?.label}. Уточните контакт клиента.`
    : !canReply ? 'Отправка из этой карточки недоступна для вашего профиля.' : ''
  const personal = !!sender && canReply && !!phone && !isNote && channel !== 'avito'
  const direct = personal || channel === 'max' && maxEnabled && !!phone && channels.includes('max')
  const lock = useRef(false)
  const attempt = useRef({ text: '', id: '', channel: '', phone: '' })
  async function sendDirect() {
    if (lock.current || !direct || !draft.trim()) return
    lock.current = true
    setSending(true)
    try {
      if (attempt.current.text !== draft || attempt.current.channel !== channel || attempt.current.phone !== phone) attempt.current = { text: draft, channel, phone, id: crypto.randomUUID() }
      const res = await fetch(`/api/crm/deals/${dealId}/${personal ? 'message' : 'max'}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: draft, channel, phone, requestId: attempt.current.id }) })
      const data = await res.json()
      if (!res.ok || !data.ok) throw new Error(data.error || 'Проверьте статус сообщения в Wazzup')
      setDrafts(prev => ({ ...prev, [channel]: prev[channel] === draft ? '' : prev[channel] }))
      attempt.current = { text: '', id: '', channel: '', phone: '' }
      onSent()
      toast.success('Мессенджер принял сообщение')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Проверьте статус сообщения в Wazzup') }
    finally { lock.current = false; setSending(false) }
  }
  async function send() {
    if (hint || sending || recording || !draft.trim() || draft.trim().length > MAX_REPLY) return
    setSending(true); setStatus('')
    try {
      const r = await fetch(`/api/crm/inbox/${contactId}/reply`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel, text: draft.trim() }),
      })
      const data = await r.json()
      if (!r.ok && !data.sent) { setStatus(data.error || 'Не удалось отправить сообщение'); return }
      setDrafts(prev => ({ ...prev, [channel]: '' }))
      setStatus(data.sent ? 'Сообщение отправлено, но не записалось в историю.' : 'Сообщение отправлено')
      onSent()
    } catch { setStatus('Ответ от сервера не получен. Проверьте историю перед повторной отправкой.') }
    finally { setSending(false) }
  }
  function select(next: ComposeChannel) { setStatus(''); setChannel(next) }
  return (
    <div className="rounded-[14px] bg-[var(--mg-surface)] px-3.5 py-3 shadow-[var(--mg-shadowCard)]">
      <div className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
        <button disabled={sending || recording} onClick={() => select('note')}
          className={`h-7 rounded-[8px] px-2.5 ${isNote ? 'bg-[var(--mg-orangeBg)] font-medium text-[var(--mg-orange)]' : 'text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)]'}`}>Примечание</button>
        <span className="mx-1 h-4 w-px bg-[var(--mg-separator)]" />
        {CHANNELS.map(c => {
          const on = channel === c.id
          const isPref = preferred === c.id
          return (
            <button key={c.id} disabled={sending || recording} onClick={() => select(c.id)} title={isPref ? `${c.label} — клиент пишет сюда` : c.label}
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
        <textarea value={isNote ? noteText : draft} onChange={e => {
          const value = e.target.value
          if (isNote) setNoteText(value)
          else {
            const changes = new Map<string, string>()
            learnDictationCase(draft, value, changes)
            for (const [key, word] of changes) {
              learned.current.set(key, word)
              if (viewerId) {
                try { storeDictationCase(localStorage, viewerId, key, word); setLastWord(word) }
                catch { /* The correction remains available in this card. */ }
              }
            }
            setDrafts(prev => ({ ...prev, [channel]: value }))
          }
        }} rows={2} disabled={sending}
          onKeyDown={e => { if (isNote && e.key === 'Enter' && (e.metaKey || e.ctrlKey) && noteText.trim() && !noteBusy) addNote() }}
          placeholder={isNote ? 'Примечание: о чём договорились, что обещали, что мешает купить (⌘↵ — записать)' : `Сообщение в ${ch?.label}`}
          className="min-h-[44px] min-w-0 flex-1 resize-y rounded-[10px] border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-3 py-2 text-[13px] outline-none focus:border-[var(--mg-tint)] disabled:opacity-50" />
        {isNote ? (
          <button onClick={addNote} disabled={noteBusy || !noteText.trim()}
            className="h-9 rounded-[10px] bg-[var(--mg-tint)] px-4 text-[13px] font-semibold text-[var(--mg-onTint)] hover:opacity-90 disabled:opacity-40">{noteBusy ? '…' : 'Записать'}</button>
        ) : (
          <button onClick={direct ? sendDirect : send} disabled={!!hint || sending || recording || !draft.trim() || draft.trim().length > MAX_REPLY} className="h-9 rounded-[10px] bg-[var(--mg-tint)] px-4 text-[13px] font-semibold text-[var(--mg-onTint)] disabled:opacity-40">{sending ? 'Отправляю…' : 'Отправить'}</button>
        )}
      </div>
      {!isNote && <div className="mt-2 flex flex-wrap items-center gap-2">
        <Dictation key={channel} onBusy={setRecording} disabled={sending}
          onText={text => setDrafts(prev => ({ ...prev, [channel]: [prev[channel]?.trimEnd(), formatDictation(text, clientName, learned.current)].filter(Boolean).join(' ') }))} />
        {lastWord && <small className="text-[var(--mg-label2)]">Словарь диктовки · {lastWord}</small>}
        {personal && <span className="text-[12px]">С номера +{sender} на {phone}</span>}
        {hint && <span className="text-[12px] text-[var(--mg-label2)]">{hint}</span>}
        {draft.trim().length > MAX_REPLY && <span>Сократите сообщение до {MAX_REPLY} символов.</span>}
        <span role="status" className="text-[12px]">{status}</span>
      </div>}
    </div>
  )
}
