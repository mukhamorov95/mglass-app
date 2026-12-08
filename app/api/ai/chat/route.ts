import { NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import type { MessageParam } from '@anthropic-ai/sdk/resources/messages/messages'
import { createClient } from '@/lib/supabase-server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { requireAnyPageAccess } from '@/lib/apiAuth'
import { markAgentRun } from '@/lib/agentMemory'
import { sanitizeHistory } from '@/lib/ai/chatHistory'
import { buildAssistantSystem, runManagerAssistant } from '@/lib/ai/managerAssistant'

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })

function adminDb() {
  return createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  )
}

export async function POST(req: Request) {
  const guard = await requireAnyPageAccess(['/ai-assistant', '/ai-sales'])
  if (guard instanceof NextResponse) return guard

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new Response('Unauthorized', { status: 401 })

  const { messages } = await req.json() as { messages: MessageParam[] }
  const service = adminDb()
  // Инструкция + база знаний команды (опыт менеджеров, правила) — оба блока под кэшем.
  const { system } = await buildAssistantSystem(service)

  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: object) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`))

      try {
        // История приходит из браузера: берём только текстовые реплики user/assistant
        // и не больше 40 — чужие блоки tool_use/tool_result подделать нельзя.
        const run = await runManagerAssistant({
          anthropic, system, messages: sanitizeHistory(messages), userDb: supabase, service,
          onText: (text) => send({ type: 'text', text }),
          onTools: (tools) => send({ type: 'tool_call', tools }),
        })

        controller.enqueue(encoder.encode('data: [DONE]\n\n'))
        const gap = run.tools.includes('note_knowledge_gap') ? ', записан пробел базы' : ''
        await markAgentRun('manager-assistant', 'info', `Ответ менеджеру: шагов ${run.steps}, инструментов ${run.toolCalls}${gap}`, { name: 'Ассистент менеджера' })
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
