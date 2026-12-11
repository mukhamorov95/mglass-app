'use client'

import { useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase-browser'
import { readDictationNames, storeDictationCase } from '@/lib/crm/dictationNames'

export function useDictationWords(viewerId: string) {
  const learned = useRef(new Map<string, string>())
  const [label, setLabel] = useState('')
  const synchronize = useRef<() => void>(() => {})
  useEffect(() => {
    learned.current = new Map()
    if (!viewerId) return
    const db = createClient()
    let closed = false
    let running = false
    let again = false
    async function sync() {
      if (running) { again = true; return }
      running = true
      try {
        const read = (scope: string) => {
          try { return readDictationNames(localStorage, scope) } catch { return new Map<string,string>() }
        }
        const legacy = read(viewerId)
        const pending = read('pending.' + viewerId)
        for (const [key, word] of [...legacy, ...pending]) learned.current.set(key, word)
        for (const [entries, migrate] of [[legacy, true], [pending, false]] as const) {
          if (!entries.size) continue
          const rows = Array.from(entries, ([word_key, spelling]) => ({ user_id: viewerId, word_key, spelling }))
          const { error } = await db.from('crm_dictation_words').upsert(rows, { onConflict: 'user_id,word_key', ignoreDuplicates: migrate })
          if (error) throw error
          for (const [key, value] of entries) {
            const storageKey = 'mglass.dictation.' + (migrate ? '' : 'pending.') + viewerId + ':' + key
            if (localStorage.getItem(storageKey) === value) localStorage.removeItem(storageKey)
          }
        }
        const { data, error } = await db.from('crm_dictation_words').select('word_key,spelling').eq('user_id', viewerId).order('word_key')
        if (error) throw error
        if (!closed && !again) {
          learned.current = new Map(data.map(row => [row.word_key, row.spelling]))
          setLabel(data.length ? 'Словарь аккаунта · ' + data.map(row => row.spelling).slice(-3).join(', ') : '')
        }
      } catch {
        if (!closed) setLabel('Словарь аккаунта пока не синхронизирован')
      } finally {
        running = false
        if (again && !closed) { again = false; void sync() }
      }
    }
    synchronize.current = sync
    void sync()
    window.addEventListener('focus', sync)
    window.addEventListener('online', sync)
    return () => { closed = true; synchronize.current = () => {}; window.removeEventListener('focus', sync); window.removeEventListener('online', sync) }
  }, [viewerId])

  function remember(key: string, word: string) {
    learned.current.set(key, word)
    if (!viewerId || word.length > 120) return
    try { storeDictationCase(localStorage, 'pending.' + viewerId, key, word) }
    catch {
      void createClient().from('crm_dictation_words').upsert({ user_id: viewerId, word_key: key, spelling: word }).then(({ error }) =>
        setLabel(error ? 'Словарь аккаунта пока не синхронизирован' : 'Словарь аккаунта · ' + word))
      return
    }
    synchronize.current()
  }
  return { learned, label, remember }
}
