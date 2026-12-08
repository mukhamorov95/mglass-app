import { describe, expect, it } from 'vitest'
import { stuckByZone } from '@/lib/crm/stuckDeals'
import { matchCard } from '@/lib/crm/pipelineBoard'

const now = Date.parse('2026-12-08T01:00:00Z')
const ago = (d: number) => new Date(now - d * 86_400_000).toISOString()

describe('stuckByZone', () => {
  const cols = [
    { name: 'Проработка', kind: 'open' as const, cards: [{ updatedAt: ago(20), responsible: 'Яна', taskState: 'none' }, { updatedAt: ago(1), responsible: 'Яна', taskState: 'late' }] },
    { name: 'КП отправлено', kind: 'open' as const, cards: [{ updatedAt: ago(15), responsible: 'Алина' }] },
    { name: 'Заказ в работе', kind: 'open' as const, cards: [{ updatedAt: ago(3), responsible: null }] },
    { name: 'Неизвестный этап', kind: 'open' as const, cards: [{ updatedAt: ago(40), responsible: 'Яна' }] },
    { name: 'Успешно реализовано', kind: 'won' as const, cards: [{ updatedAt: ago(90), responsible: 'Яна' }] },
  ]
  const s = stuckByZone(cols, now)

  it('зоны — через stageZone, без зоны — отдельной строкой в конце, закрытые не считаются', () => {
    expect(s.zones).toEqual([
      { zone: 1, stuck: 1, open: 2 },
      { zone: 2, stuck: 1, open: 1 },
      { zone: 3, stuck: 0, open: 1 },
      { zone: null, stuck: 1, open: 1 },
    ])
    expect(s.total).toEqual({ stuck: 3, open: 5 })
  })

  it('по ответственным: знаменатель — все их открытые, сортировка по зависшим', () => {
    expect(s.people).toEqual([
      { name: 'Яна', stuck: 2, open: 3, noTask: 1 },
      { name: 'Алина', stuck: 1, open: 1, noTask: 0 },
      { name: 'без ответственного', stuck: 0, open: 1, noTask: 0 },
    ])
  })

  it('порог настраивается', () => {
    expect(stuckByZone(cols, now, 2).total).toEqual({ stuck: 4, open: 5 })
  })
})

describe('пресет воронки «Без движения» — то же правило', () => {
  it('matchCard: открытая старая — да, свежая и закрытая — нет', () => {
    const base = { id: 1, origin: 'amo' as const, stageId: 1, name: 'x', contact: null, phones: [], price: null, tags: [], source: null, product: null, orderNo: null, responsibleId: 1, responsible: 'Яна', createdAt: ago(60), closedAt: null, taskState: 'none' as const, taskAt: null, lossReason: null, url: '' }
    expect(matchCard({ ...base, updatedAt: ago(20) }, { stuckDays: 14 }, now)).toBe(true)
    expect(matchCard({ ...base, updatedAt: ago(3) }, { stuckDays: 14 }, now)).toBe(false)
    expect(matchCard({ ...base, updatedAt: ago(20), closedAt: ago(19) }, { stuckDays: 14 }, now)).toBe(false)
  })
})
