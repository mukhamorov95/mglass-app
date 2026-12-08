import { describe, expect, it } from 'vitest'
import { LOST, matchCard, periodRange, WON, type BoardCard } from '@/lib/crm/pipelineBoard'

// Понедельник 07.12.2026, 12:00 МСК
const NOW = Date.parse('2026-12-07T12:00:00+03:00')
const card = (p: Partial<BoardCard>): BoardCard => ({
  id: 1, origin: 'amo', stageId: 10, name: 'x', contact: null, phones: [], price: null, tags: [], source: null,
  product: null, orderNo: null, responsibleId: 5, responsible: 'Яна', createdAt: '2026-12-07T08:00:00.000Z',
  updatedAt: '2026-12-07T08:00:00.000Z', closedAt: null, taskState: 'future', taskAt: null, lossReason: null, url: '', ...p,
})

describe('periodRange (МСК)', () => {
  it('сегодня и вчера — московские сутки', () => {
    expect(periodRange('today', NOW)).toEqual({ from: '2026-12-06T21:00:00.000Z', to: '2026-12-07T21:00:00.000Z' })
    expect(periodRange('yesterday', NOW)).toEqual({ from: '2026-12-05T21:00:00.000Z', to: '2026-12-06T21:00:00.000Z' })
  })
  it('неделя с понедельника, прошлая неделя — 7 дней до неё', () => {
    expect(periodRange('week', NOW).from).toBe('2026-12-06T21:00:00.000Z')
    expect(periodRange('prevweek', NOW)).toEqual({ from: '2026-11-29T21:00:00.000Z', to: '2026-12-06T21:00:00.000Z' })
  })
  it('месяц, прошлый месяц, квартал, год', () => {
    expect(periodRange('month', NOW).from).toBe('2026-11-30T21:00:00.000Z')
    expect(periodRange('prevmonth', NOW)).toEqual({ from: '2026-10-31T21:00:00.000Z', to: '2026-11-30T21:00:00.000Z' })
    expect(periodRange('quarter', NOW).from).toBe('2026-09-30T21:00:00.000Z')
    expect(periodRange('year', NOW).from).toBe('2025-12-31T21:00:00.000Z')
  })
})

describe('matchCard: фильтры как в amo', () => {
  it('период создания сравнивает даты, а не строки разного формата', () => {
    const created = periodRange('today', NOW)
    expect(matchCard(card({ createdAt: '2026-12-07T06:00:00+00:00' }), { created }, NOW)).toBe(true)
    expect(matchCard(card({ createdAt: '2026-12-06T20:59:00.000Z' }), { created }, NOW)).toBe(false)
  })
  it('успешные и нереализованные', () => {
    expect(matchCard(card({ stageId: WON }), { status: 'won' }, NOW)).toBe(true)
    expect(matchCard(card({ stageId: 10 }), { status: 'won' }, NOW)).toBe(false)
    expect(matchCard(card({ stageId: LOST }), { status: 'lost' }, NOW)).toBe(true)
  })
  it('только мои: amo по id пользователя amo, приложение по uuid', () => {
    const mine = { uuid: 'u1', amoId: 5 }
    expect(matchCard(card({ responsibleId: 5 }), { mine }, NOW)).toBe(true)
    expect(matchCard(card({ responsibleId: 6 }), { mine }, NOW)).toBe(false)
    expect(matchCard(card({ origin: 'app', responsibleId: 0, responsibleUuid: 'u1' }), { mine }, NOW)).toBe(true)
    expect(matchCard(card({ origin: 'app', responsibleId: 0, responsibleUuid: 'u2' }), { mine }, NOW)).toBe(false)
    expect(matchCard(card({ responsibleId: 5 }), { mine: { uuid: 'u1', amoId: null } }, NOW)).toBe(false)
  })
  it('кем создана', () => {
    expect(matchCard(card({ createdBy: 'Яна' }), { createdBy: ['Яна'] }, NOW)).toBe(true)
    expect(matchCard(card({ createdBy: null }), { createdBy: ['Яна'] }, NOW)).toBe(false)
  })
})
