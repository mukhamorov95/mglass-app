'use client'

import { useEffect } from 'react'

// Возврат из карточки, восстановление из bfcache и восстановление связи.
// Фоновое чтение никогда не запрашивает принудительный импорт из amo.
export function useCrmRefresh(load: () => Promise<unknown>, paused = false, interval = 0) {
  useEffect(() => {
    if (paused) return
    let busy = false
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (document.hidden || busy || !navigator.onLine) return
        busy = true
        void load().finally(() => { busy = false })
      }, 200)
    }
    const restore = (e: PageTransitionEvent) => { if (e.persisted) refresh() }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', restore)
    window.addEventListener('online', refresh)
    const poll = interval ? setInterval(refresh, interval) : undefined
    return () => {
      clearTimeout(timer)
      clearInterval(poll)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', restore)
      window.removeEventListener('online', refresh)
    }
  }, [load, paused, interval])
}
