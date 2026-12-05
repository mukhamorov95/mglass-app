import { describe, it, expect } from 'vitest'
import { sortQueue, queuePlace, queueText } from '@/lib/production/cuttingQueue'

const d = (day: string) => Date.parse(`${day}T00:00:00Z`)

describe('очередь на резку', () => {
  it('раньше срок — раньше режут', () => {
    const q = sortQueue([
      { id: 3, deadlineMs: d('2026-12-20') },
      { id: 1, deadlineMs: d('2026-12-10') },
      { id: 2, deadlineMs: d('2026-12-15') },
    ])
    expect(q.map(o => o.id)).toEqual([1, 2, 3])
  })

  it('срочный идёт первым независимо от срока: пометка владельца старше расчёта', () => {
    const q = sortQueue([
      { id: 1, deadlineMs: d('2026-12-10') },
      { id: 2, deadlineMs: d('2026-12-30'), urgent: true },
    ])
    expect(q.map(o => o.id)).toEqual([2, 1])
  })

  it('без срока — в конец, а не в начало', () => {
    const q = sortQueue([
      { id: 1, deadlineMs: null },
      { id: 2, deadlineMs: d('2026-12-30') },
    ])
    expect(q.map(o => o.id)).toEqual([2, 1])
  })

  it('равный срок — по номеру заказа: очередь не прыгает между открытиями страницы', () => {
    const a = sortQueue([{ id: 9, deadlineMs: d('2026-12-10') }, { id: 4, deadlineMs: d('2026-12-10') }])
    const b = sortQueue([{ id: 4, deadlineMs: d('2026-12-10') }, { id: 9, deadlineMs: d('2026-12-10') }])
    expect(a.map(o => o.id)).toEqual([4, 9])
    expect(b.map(o => o.id)).toEqual(a.map(o => o.id))
  })

  it('место считается с единицы и знает общее число', () => {
    const q = [
      { id: 1, deadlineMs: d('2026-12-10') },
      { id: 2, deadlineMs: d('2026-12-15') },
      { id: 3, deadlineMs: d('2026-12-20') },
    ]
    expect(queuePlace(q, 2)).toEqual({ position: 2, total: 3 })
    expect(queueText(queuePlace(q, 2))).toBe('№ 2 из 3 на резку')
  })

  it('заказа в очереди нет — места нет, а не первое место', () => {
    expect(queuePlace([{ id: 1, deadlineMs: null }], 77)).toBeNull()
    expect(queueText(null)).toBeNull()
  })
})
