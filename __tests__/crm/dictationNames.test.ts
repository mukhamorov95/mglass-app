import { expect, it } from 'vitest'
import { formatDictation, learnDictationCase } from '@/lib/crm/dictationNames'

it('uses the client name and case corrections without rewriting similar words', () => {
  const learned = new Map<string,string>()
  learnDictationCase('спасибо, елена', 'спасибо, Елена', learned)
  expect(formatDictation('анна, елена и ананас', 'Анна', learned)).toBe('Анна, Елена и ананас')
})
