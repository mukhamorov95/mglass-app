import { describe, expect, it, vi } from 'vitest'
import { runAvitoManager } from '@/lib/ai-tools/avitoManagerRuntime'
import type { DialogMsg } from '@/lib/ai-tools/avitoGuards'

const { create } = vi.hoisted(() => ({ create: vi.fn() }))
vi.mock('@anthropic-ai/sdk', () => ({
  default: class { messages = { create } },
}))

describe('shadow qualification request', () => {
  const client: DialogMsg = { from: 'client', text: 'Нужно зеркало' }
  const manager: DialogMsg = { from: 'manager', text: 'Какой размер?' }

  it.each([
    { history: [client, manager], shadow: true, roles: ['user', 'assistant', 'user'] },
    { history: [client], shadow: true, roles: ['user'] },
    { history: [client, manager], shadow: false, roles: ['user', 'assistant'] },
  ])('preserves the dialogue and sends the expected roles: $roles', async ({ history, shadow, roles }) => {
    create.mockResolvedValue({ content: [{ type: 'tool_use', input: { reply: 'Уточню.' } }] })
    await runAvitoManager(history, {}, { shadowQualification: shadow })
    const messages = create.mock.lastCall![0].messages as Array<{ role: string; content: string }>
    expect(messages.map(m => m.role)).toEqual(roles)
    expect(messages.slice(0, history.length).map(m => m.content)).toEqual(history.map(m => m.text))
  })
})
