'use client'

import { dictatedLayout } from '@/lib/crm/dictationLayout'
import { useEffect, useRef, useState } from 'react'

type BrowserRecognition = {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

export default function Dictation({ onText, onBusy, disabled }: { onText: (text: string) => void; onBusy?: (busy: boolean) => void; disabled?: boolean }) {
  const [phase, setPhase] = useState<'idle' | 'starting' | 'recording' | 'processing'>('idle')
  useEffect(() => { onBusy?.(phase !== 'idle') }, [onBusy, phase])
  const [preview, setPreview] = useState('')
  const [error, setError] = useState('')
  const recording = useRef<MediaRecorder | null>(null)
  const active = useRef<AbortController | null>(null)
  const recognition = useRef<BrowserRecognition | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    active.current?.abort()
    if (recognition.current) {
      recognition.current.onresult = null
      recognition.current.onend = null
      recognition.current.onerror = null
      recognition.current.abort()
    }
    if (timer.current) clearTimeout(timer.current)
    if (recording.current?.state === 'recording') recording.current.stop()
  }, [])

  async function start() {
    if (active.current) return
    const request = new AbortController()
    active.current = request
    setError('')
    setPhase('starting')
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (request.signal.aborted) { stream.getTracks().forEach(track => track.stop()); return }
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(type => MediaRecorder.isTypeSupported(type))
      if (!mimeType) throw new Error('В этом браузере нет поддержки записи')
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 })
      recording.current = recorder
      const chunks: Blob[] = []
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      recorder.onstop = async () => {
        stream?.getTracks().forEach(track => track.stop())
        if (timer.current) clearTimeout(timer.current)
        if (request.signal.aborted) return
        setPhase('processing')
        try {
          const form = new FormData()
          form.append('audio', new Blob(chunks, { type: mimeType }), 'dictation.' + mimeType.split('/')[1].split(';')[0])
          const response = await fetch('/api/crm/dictation', { method: 'POST', body: form, signal: request.signal })
          const data = await response.json()
          if (!response.ok || !data.text) throw new Error(data.error || 'Не удалось распознать речь')
          if (!request.signal.aborted) onText(data.text)
        } catch (e) {
          if (!request.signal.aborted) setError(e instanceof Error ? e.message : 'Ошибка распознавания')
        } finally {
          if (!request.signal.aborted) { active.current = null; setPhase('idle') }
        }
      }
      recorder.start()
      setPhase('recording')
      timer.current = setTimeout(() => { if (recorder.state === 'recording') recorder.stop() }, 180000)
    } catch {
      stream?.getTracks().forEach(track => track.stop())
      if (!request.signal.aborted) {
        active.current = null
        setError('Не удалось включить микрофон. Проверьте разрешение на запись в браузере.')
        setPhase('idle')
      }
    }
  }

  function startBrowserDictation() {
    const browser = window as unknown as { SpeechRecognition?: new () => BrowserRecognition; webkitSpeechRecognition?: new () => BrowserRecognition }
    const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition
    if (!Recognition) { void start(); return }
    const engine = new Recognition()
    recognition.current = engine
    engine.lang = 'ru-RU'
    engine.continuous = true
    engine.interimResults = true
    const request = new AbortController()
    active.current = request
    let transcript = ''
    engine.onresult = event => {
      const phrases = Array.from(event.results, result => result[0].transcript.trim()).filter(Boolean)
      transcript = dictatedLayout(phrases.join(' '))
      setPreview(transcript)
    }
    engine.onerror = () => setError('Проверьте разрешение на микрофон и соединение.')
    engine.onend = async () => {
      recognition.current = null
      if (request.signal.aborted) return
      if (transcript) {
        setPhase('processing')
        let text = transcript
        try {
          const r = await fetch('/api/crm/dictation/format', { method: 'POST',
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }),
            signal: AbortSignal.any([request.signal, AbortSignal.timeout(5500)]) })
          if (r.ok) text = (await r.json()).text || transcript
        } catch { /* Keep the live transcript. */ }
        if (!request.signal.aborted) onText(text)
      }
      if (!request.signal.aborted) { active.current = null; setPreview(''); setPhase('idle') }
    }
    try { engine.start(); setError(''); setPhase('recording') }
    catch { active.current = null; recognition.current = null; void start() }
  }

  return <div>
    <button type="button" disabled={disabled || phase === 'starting' || phase === 'processing'}
      onClick={() => { if (recognition.current) recognition.current.stop(); else if (phase === 'recording') recording.current?.stop(); else startBrowserDictation() }}
      className="inline-flex min-h-9 items-center gap-2 rounded-full bg-[var(--mg-tint)] px-4 text-[13px] font-semibold text-[var(--mg-onTint)] hover:opacity-90 disabled:opacity-60">
      {phase === 'recording' ? '■ Завершить диктовку' : phase === 'processing' ? 'Оформляю текст…' : phase === 'starting' ? 'Включаю…' : '🎙 Надиктовать'}
    </button>
    {preview && <p className="whitespace-pre-line text-xs text-[var(--mg-label2)]">{preview}</p>}
    {error && <div>
      <p role="alert" className="text-xs text-[var(--mg-red)]">{error}</p>

    </div>}
  </div>
}
