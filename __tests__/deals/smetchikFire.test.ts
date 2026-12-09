import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { fireUrlOk } from '@/lib/deals/smetchikFire'

describe('fireUrlOk — токен сметчика уходит только на адрес запуска задачи Claude', () => {
  it('настоящий Fire URL', () => {
    expect(fireUrlOk('https://api.anthropic.com/v1/claude_code/routines/trig_01ABCdef234/fire')).toBe(true)
  })
  it('чужой хост, http, другой путь — нет', () => {
    expect(fireUrlOk('https://evil.example.com/v1/claude_code/routines/trig_01ABC/fire')).toBe(false)
    expect(fireUrlOk('http://api.anthropic.com/v1/claude_code/routines/trig_01ABC/fire')).toBe(false)
    expect(fireUrlOk('https://api.anthropic.com/v1/messages')).toBe(false)
    expect(fireUrlOk('не адрес')).toBe(false)
  })
})
