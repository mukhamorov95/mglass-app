import { describe, expect, it } from 'vitest'
import { smetchikProgress, type SmetchikMetrics } from '@/lib/smeta/level'

const base: SmetchikMetrics = { rules: 0, estimates: 0, kpDrafts: 0, questionsAsked: 0, lessonsOpen: 0, lessonsLearned: 0, queue: 0, factChecked: 0, factErrorPct: null, ratesToReview: 9 }

describe('уровень сметчика', () => {
  it('без правил — уровень 0, следующий «Знает методику»', () => {
    const p = smetchikProgress(base)
    expect(p.level).toBe(0)
    expect(p.next?.n).toBe(1)
    expect(p.next?.pct).toBe(50)
  })
  it('12 правил, 0 смет — уровень 1, дальше первые сметы', () => {
    const p = smetchikProgress({ ...base, rules: 12 })
    expect(p.level).toBe(1)
    expect(p.next?.title).toBe('Первые сметы')
    expect(p.next?.pct).toBe(0)
  })
  it('уровни берутся по порядку: факт без смет не засчитывается', () => {
    const p = smetchikProgress({ ...base, rules: 12, factChecked: 100, factErrorPct: 2 })
    expect(p.level).toBe(1)
  })
  it('всё выполнено — максимальный уровень, следующего нет', () => {
    const p = smetchikProgress({ ...base, rules: 30, estimates: 60, kpDrafts: 40, lessonsLearned: 10, ratesToReview: 0, factChecked: 60, factErrorPct: 4 })
    expect(p.level).toBe(5)
    expect(p.next).toBeNull()
  })
})
