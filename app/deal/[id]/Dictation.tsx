'use client'

import { useEffect, useRef, useState } from 'react'

type Recognition = {
  lang: string
  onresult: ((event: { results: SpeechRecognitionResultList }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

export default function Dictation({ append, active, setActive, disabled }: {
  append: (text: string) => void; active: boolean; setActive: (v: boolean) => void; disabled: boolean
}) {
  const recognition = useRef<Recognition | null>(null)
  const [error, setError] = useState('')
  useEffect(() => () => {
    const current = recognition.current
    if (current) {
      current.onend = current.onerror = current.onresult = null
      current.abort()
    }
  }, [])

  function toggle() {
    setError('')
    if (recognition.current) { recognition.current.stop(); return }
    const browser = window as Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }
    const Speech = browser.SpeechRecognition ?? browser.webkitSpeechRecognition
    if (!Speech) { setError('В этом браузере используйте диктовку клавиатуры в поле сообщения.'); return }
    const current = new Speech()
    current.lang = 'ru-RU'
    current.onresult = e => {
      const text = Array.from(e.results).filter(r => r.isFinal).map(r => r[0].transcript.trim()).join(' ')
      if (text) append(text)
    }
    current.onerror = e => setError(e.error === 'not-allowed' ? 'Разрешите микрофон для этого сайта в настройках браузера.' : 'Не удалось распознать речь. Попробуйте ещё раз или используйте диктовку клавиатуры.')
    current.onend = () => { recognition.current = null; setActive(false) }
    try { current.start(); recognition.current = current; setActive(true) }
    catch { setError('Микрофон недоступен. Проверьте разрешение в браузере.') }
  }

  return <>
    <button type="button" disabled={disabled} onClick={toggle} aria-pressed={active}
      className="rounded-lg border border-[var(--mg-separator)] px-3 py-1.5 text-[13px]">
      {active ? 'Остановить диктовку' : '🎙 Надиктовать'}
    </button>
    {error && <span role="alert" className="text-[12px] text-[var(--mg-red)]">{error}</span>}
  </>
}
