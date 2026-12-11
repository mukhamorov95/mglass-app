import { expect, it } from 'vitest'
import { formatDictation, learnDictationCase } from '@/lib/crm/dictationNames'

it('uses the client name and case corrections without rewriting similar words', () => {
  const learned = new Map<string,string>()
  learnDictationCase('спасибо, елена', 'спасибо, Елена', learned)
  expect(formatDictation('анна, елена и ананас', 'Анна', learned)).toBe('Анна, Елена и ананас')
})

it('restores a corrected name on reopening for the same manager', async () => {
  const { readDictationNames, storeDictationCase } = await import('@/lib/crm/dictationNames')
  const rows = new Map<string,string>()
  const storage = {
    get length() { return rows.size },
    key: (i: number) => Array.from(rows.keys())[i],
    setItem: (key: string, value: string) => rows.set(key, value),
    getItem: (key: string) => rows.get(key),
  } as unknown as Storage
  storeDictationCase(storage, 'a', 'елена', 'Елена')
  expect(formatDictation('елена', 'Анна', readDictationNames(storage, 'a'))).toBe('Елена')
  expect(readDictationNames(storage, 'b').size).toBe(0)
})
