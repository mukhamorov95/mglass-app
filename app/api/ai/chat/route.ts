import { NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import type { MessageParam, ToolUseBlock } from '@anthropic-ai/sdk/resources/messages/messages'
import { AI_TOOLS, executeTool } from '@/lib/ai-tools'
import { createClient } from '@/lib/supabase-server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { buildSalesManagerPrompt } from '@/lib/salesManagerPrompt'
import { requireAnyPageAccess } from '@/lib/apiAuth'
import { AI_MODELS } from '@/lib/aiModels'
import { markAgentRun } from '@/lib/agentMemory'
import { sanitizeHistory } from '@/lib/ai/chatHistory'

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })

function adminDb() {
  return createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  )
}

async function getSystemPrompt(): Promise<string> {
  try {
    const db = adminDb()
    const [bonusRes, scriptRes] = await Promise.all([
      db.from('sales_bonuses').select('name, description, conditions, value, type').eq('active', true).order('sort_order'),
      db.from('sales_scripts').select('category, title, trigger_desc, body, is_featured').eq('active', true).eq('is_featured', true).order('sort_order'),
    ])
    return buildSalesManagerPrompt(bonusRes.data ?? [], scriptRes.data ?? [])
  } catch {
    const { DEFAULT_SALES_PROMPT } = await import('@/lib/salesManagerPrompt')
    return DEFAULT_SALES_PROMPT
  }
}

const MAX_TOOL_STEPS = 8
export async function POST(req: Request) {
  const guard = await requireAnyPageAccess(['/ai-assistant', '/ai-sales'])
  if (guard instanceof NextResponse) return guard

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new Response('Unauthorized', { status: 401 })

  const { messages } = await req.json() as { messages: MessageParam[] }
  const systemPrompt = await getSystemPrompt()

  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: object) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`))

      try {
        // История приходит из браузера: берём только текстовые реплики user/assistant
        // и не больше 40 — чужие блоки tool_use/tool_result подделать нельзя.
        let currentMessages: MessageParam[] = sanitizeHistory(messages)
        let steps = 0
        let toolCalls = 0

        while (true) {
          const apiStream = anthropic.messages.stream({
            model: AI_MODELS.smart,
            max_tokens: 4096,
            // Системный промпт большой и одинаковый — кэшируем.
            system: [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }],
            messages: currentMessages,
            tools: AI_TOOLS,
          })

          apiStream.on('text', (textDelta) => send({ type: 'text', text: textDelta }))

          const message = await apiStream.finalMessage()

          if (message.stop_reason !== 'tool_use') break
          // Предел цикла: без него модель могла гонять инструменты бесконечно.
          if (++steps >= MAX_TOOL_STEPS) {
            send({ type: 'text', text: '\n\n(Остановился: слишком много шагов. Уточните вопрос.)' })
            break
          }

          const toolUseBlocks = message.content.filter(
            (b): b is ToolUseBlock => b.type === 'tool_use'
          )

          toolCalls += toolUseBlocks.length
          send({ type: 'tool_call', tools: toolUseBlocks.map((t) => t.name) })

          const toolResults = await Promise.all(
            toolUseBlocks.map(async (block) => ({
              type: 'tool_result' as const,
              tool_use_id: block.id,
              content: await executeTool(block.name, block.input as Record<string, unknown>, supabase),
            }))
          )

          currentMessages = [
            ...currentMessages,
            { role: 'assistant', content: message.content },
            { role: 'user', content: toolResults },
          ]
        }

        controller.enqueue(encoder.encode('data: [DONE]\n\n'))
        await markAgentRun('manager-assistant', 'info', `Ответ менеджеру: шагов ${steps + 1}, инструментов ${toolCalls}`, { name: 'Ассистент менеджера' })
      } catch (err) {
        send({ type: 'error', error: err instanceof Error ? err.message : 'Ошибка сервера' })
        await markAgentRun('manager-assistant', 'error', `Ошибка ответа: ${(err instanceof Error ? err.message : 'сервер').slice(0, 200)}`, { name: 'Ассистент менеджера' })
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  })
}
