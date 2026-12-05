'use client'

import { useEffect, useRef } from 'react'

// BT-сканер — это клавиатура: символы приходят подряд, строка заканчивается Enter.
// Копим буфер и отдаём код на Enter; пауза дольше полсекунды обнуляет набор, иначе
// случайное нажатие склеилось бы со следующим сканом.
//
// Ввод в поле не перехватываем: человек там печатает руками.
export function useScanner(on: boolean, onCode: (code: string) => void) {
  const buf = useRef('')
  const last = useRef(0)
  const cb = useRef(onCode)
  useEffect(() => { cb.current = onCode })

  useEffect(() => {
    if (!on) return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return
      const now = Date.now()
      if (now - last.current > 500) buf.current = ''
      last.current = now
      if (e.key === 'Enter') { const b = buf.current; buf.current = ''; if (b) cb.current(b) }
      else if (e.key.length === 1) buf.current += e.key
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [on])
}
