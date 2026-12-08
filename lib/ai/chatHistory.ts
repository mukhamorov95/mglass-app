// История диалога ассистента менеджера приходит из браузера. Берём только текст
// реплик user/assistant, последние 40 — подделать блоки tool_use/tool_result нельзя.
import type { MessageParam } from '@anthropic-ai/sdk/resources/messages/messages'

const MAX_HISTORY = 40

export function sanitizeHistory(raw: unknown): MessageParam[] {
  if (!Array.isArray(raw)) return []
  const out: MessageParam[] = []
  for (const m of raw.slice(-MAX_HISTORY)) {
    const role = (m as { role?: unknown })?.role
    const content = (m as { content?: unknown })?.content
    if (role !== 'user' && role !== 'assistant') continue
    const text = typeof content === 'string' ? content
      : Array.isArray(content) ? content.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n')
      : ''
    if (text.trim()) out.push({ role, content: text.slice(0, 8000) })
  }
  while (out.length && out[0].role !== 'user') out.shift()
  return out
}

