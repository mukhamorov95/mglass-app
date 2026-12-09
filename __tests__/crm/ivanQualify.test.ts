import { describe, it, expect } from 'vitest'
import { dialogFromEvents, missingCore, needsRun } from '@/lib/crm/ivanQualify'

describe('ivanQualify', () => {
  it('строит диалог по времени, без звонков и пустых сообщений', () => {
    const d = dialogFromEvents([
      { kind: 'message', direction: 'out', text: 'Здравствуйте!', occurred_at: '2026-12-09T10:01:00Z' },
      { kind: 'call', direction: 'in', text: null, occurred_at: '2026-12-09T09:00:00Z' },
      { kind: 'message', direction: 'in', text: 'Нужна душевая', occurred_at: '2026-12-09T10:00:00Z' },
      { kind: 'message', direction: 'in', text: '  ', occurred_at: '2026-12-09T10:02:00Z' },
    ])
    expect(d).toEqual([{ from: 'client', text: 'Нужна душевая' }, { from: 'manager', text: 'Здравствуйте!' }])
  })
  it('называет недостающее и считает чистовую по старому флагу', () => {
    const m = missingCore({ product: true, sizes: true, object_ready: true })
    expect(m).not.toContain('Изделие определено')
    expect(m).not.toContain('Известно про чистовую отделку')
    expect(m).toContain('Телефон получен')
  })
  it('перезапускает только после нового сообщения клиента', () => {
    expect(needsRun('2026-12-09T10:00:00Z', null)).toBe(true)
    expect(needsRun('2026-12-09T10:00:00Z', '2026-12-09T10:00:00Z')).toBe(false)
    expect(needsRun('2026-12-09T11:00:00Z', '2026-12-09T10:00:00Z')).toBe(true)
  })
})
