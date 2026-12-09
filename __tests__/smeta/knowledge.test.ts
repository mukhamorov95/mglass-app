import { describe, it, expect } from 'vitest'
import { answerLesson, cleanRule, formatSmetaRules, kpCorrections, kpLesson, kpLessonPrefix } from '@/lib/smeta/knowledge'
import { KNOWLEDGE_CATEGORIES } from '@/lib/knowledge/aiKnowledge'

describe('база сметчика', () => {
  it('раздел «Сметы» есть и он только для команды', () => {
    const c = KNOWLEDGE_CATEGORIES.find(x => x.key === 'smeta')
    expect(c && 'team' in c).toBe(true)
  })

  it('правило владельца не обезличивается: размеры и суммы целы', () => {
    const r = cleanRule('Стекло 10 мм', 'Душевая 1200 х 2000, закалка 10 мм — себестоимость 12 000 ₽ за м²')
    expect(r?.content).toContain('1200 х 2000')
    expect(cleanRule('ab', 'коротко')).toBeNull()
  })

  it('форматирование списком', () => {
    expect(formatSmetaRules([{ title: 'Монтаж', content: ' отдельной строкой ' }])).toBe('- Монтаж: отдельной строкой')
  })

  it('поправка КП: убрал, добавил, сдвинул сумму; мелочь до 3% — не поправка', () => {
    const smeta = [
      { name: 'Душевая', qty: '1', price: '100000', sum: '100000' },
      { name: 'Монтаж', sum: '15000' },
      { name: 'Доставка', sum: '5000' },
    ]
    const edited = [
      { name: 'Душевая', qty: '1', price: '101000', sum: '101000' },
      { name: 'Монтаж', sum: '20000' },
      { name: 'Порог', sum: '3000' },
    ]
    const ch = kpCorrections(smeta, edited)
    expect(ch).toHaveLength(3)
    expect(ch.join('|')).toMatch(/Монтаж.*15.000 ₽ → 20.000 ₽/)
    expect(ch.join('|')).toContain('убрал «Доставка»')
    expect(ch.join('|')).toContain('добавил «Порог»')
    expect(kpCorrections(smeta, smeta)).toEqual([])
  })

  it('урок по КП начинается с префикса — повторное сохранение заменяет предложение', () => {
    const t = kpLesson('0245-1', 'душевая', ['убрал «Доставка»'])
    expect(t.startsWith(kpLessonPrefix('0245-1'))).toBe(true)
    expect(t.length).toBeLessThanOrEqual(300 + 200)
  })

  it('урок из ответа менеджера', () => {
    expect(answerLesson('Стекло прозрачное?', 'Да, осветлённое', 'душевая')).toContain('«Да, осветлённое»')
  })
})
