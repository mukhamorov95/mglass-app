import { describe, expect, it } from 'vitest'
import { retimeAmoCards, LOST, type BoardCard } from '@/lib/crm/pipelineBoard'

const card = (over: Partial<BoardCard>): BoardCard => ({
  id: 1, origin: 'amo', stageId: 100, name: 'x', contact: null, phones: [], price: null, tags: [],
  source: null, product: null, orderNo: null, responsibleId: 1, responsible: null,
  createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', closedAt: null,
  taskState: 'future', taskAt: null, lossReason: null, url: '', ...over,
})

describe('retimeAmoCards — снимок amo пересчитывается на сейчас', () => {
  const now = Date.parse('2026-12-10T12:00:00Z')
  it('задача из прошлого в старом снимке становится просроченной', () => {
    const [c] = retimeAmoCards([card({ taskAt: '2026-12-09T09:00:00Z', taskState: 'future' })], now)
    expect(c.taskState).toBe('late')
  })
  it('задача сегодня по Москве — today', () => {
    const [c] = retimeAmoCards([card({ taskAt: '2026-12-10T18:00:00Z' })], now)
    expect(c.taskState).toBe('today')
  })
  it('без задачи — none; закрытые и сделки приложения не трогаем', () => {
    const [a, b, c] = retimeAmoCards([
      card({ taskAt: null }),
      card({ stageId: LOST, taskAt: '2026-12-01T00:00:00Z', taskState: 'future' }),
      card({ origin: 'app', taskAt: '2026-12-01T00:00:00Z', taskState: 'future' }),
    ], now)
    expect(a.taskState).toBe('none')
    expect(b.taskState).toBe('future')
    expect(c.taskState).toBe('future')
  })
})
