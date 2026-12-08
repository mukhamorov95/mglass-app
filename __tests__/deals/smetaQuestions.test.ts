import { describe, it, expect } from 'vitest'
import { applyAnswers, type SmetaQuestion } from '@/lib/deals/smetaServer'

const q = (text: string, answer: string | null = null): SmetaQuestion => ({ q: text, answer, answered_by: null, answered_at: null })

describe('ответы менеджера на вопросы сметчика', () => {
  it('записывает ответ по номеру вопроса, пустые пропускает', () => {
    const r = applyAnswers([q('Высота проёма?'), q('Стекло прозрачное?')], { 0: ' 2100 ', 1: '  ' }, 'Яна', '2026-12-08T10:00:00Z')
    expect(r[0]).toEqual({ q: 'Высота проёма?', answer: '2100', answered_by: 'Яна', answered_at: '2026-12-08T10:00:00Z' })
    expect(r[1].answer).toBeNull()
  })
  it('прежний ответ не затирается, если поле не прислали', () => {
    const r = applyAnswers([q('Высота?', '2100')], {}, 'Яна', 'now')
    expect(r[0].answer).toBe('2100')
  })
})
