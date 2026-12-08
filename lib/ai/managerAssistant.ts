// Ассистент менеджера — одно место для «модель + инструкция + инструменты + цикл +
// память». Им пользуются и маршрут /api/ai/chat (поток в браузер), и проверка
// scripts/evals/manager-assistant (тот же промпт и та же база, без браузера).

import Anthropic from '@anthropic-ai/sdk'
import type { MessageParam, TextBlockParam, ToolUseBlock } from '@anthropic-ai/sdk/resources/messages/messages'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AI_TOOLS, executeTool } from '@/lib/ai-tools'
import { AI_MODELS } from '@/lib/aiModels'
import { buildSalesManagerPrompt, DEFAULT_SALES_PROMPT } from '@/lib/salesManagerPrompt'
import {
  ASSISTANT_KNOWLEDGE_TOOLS, executeAssistantKnowledgeTool, knowledgeSystemBlock, loadAssistantKnowledge,
} from '@/lib/knowledge/assistantKnowledge'

export const MAX_TOOL_STEPS = 8
export const ASSISTANT_TOOLS = [...AI_TOOLS, ...ASSISTANT_KNOWLEDGE_TOOLS]

export async function loadBasePrompt(service: SupabaseClient): Promise<string> {
  try {
    const [bonusRes, scriptRes] = await Promise.all([
      service.from('sales_bonuses').select('name, description, conditions, value, type').eq('active', true).order('sort_order'),
      service.from('sales_scripts').select('category, title, trigger_desc, body, is_featured').eq('active', true).eq('is_featured', true).order('sort_order'),
    ])
    return buildSalesManagerPrompt(bonusRes.data ?? [], scriptRes.data ?? [])
  } catch {
    return DEFAULT_SALES_PROMPT
  }
}

// Два блока системного промпта, оба под кэшем: инструкция меняется редко,
// база знаний — когда владелец её правит (кэш на минуту в loadAssistantKnowledge).
export async function buildAssistantSystem(service: SupabaseClient): Promise<{ system: TextBlockParam[]; knowledgeChars: number }> {
  const [base, knowledge] = await Promise.all([loadBasePrompt(service), loadAssistantKnowledge(service)])
  const system: TextBlockParam[] = [{ type: 'text', text: base }]
  const kb = knowledgeSystemBlock(knowledge)
  if (kb) system.push({ type: 'text', text: kb })
  system[system.length - 1].cache_control = { type: 'ephemeral' }
  return { system, knowledgeChars: knowledge.length }
}

export type AssistantRun = { text: string; steps: number; toolCalls: number; tools: string[]; stoppedByLimit: boolean }

export async function runManagerAssistant(opts: {
  anthropic: Anthropic
  system: TextBlockParam[]
  messages: MessageParam[]
  userDb: SupabaseClient       // клиент человека (RLS) — для материалов и расчётов
  service: SupabaseClient      // только для записи пробелов базы знаний
  dryRun?: boolean             // проверка (eval): пробелы в базу не пишем
  onText?: (delta: string) => void
  onTools?: (names: string[]) => void
}): Promise<AssistantRun> {
  let currentMessages = opts.messages
  let steps = 0
  let toolCalls = 0
  const tools: string[] = []
  let text = ''

  while (true) {
    const apiStream = opts.anthropic.messages.stream({
      model: AI_MODELS.smart,
      max_tokens: 4096,
      system: opts.system,
      messages: currentMessages,
      tools: ASSISTANT_TOOLS,
    })
    apiStream.on('text', (d) => { text += d; opts.onText?.(d) })
    const message = await apiStream.finalMessage()

    if (message.stop_reason !== 'tool_use') break
    // Предел цикла: без него модель могла гонять инструменты бесконечно.
    if (++steps >= MAX_TOOL_STEPS) {
      const tail = '\n\n(Остановился: слишком много шагов. Уточните вопрос.)'
      text += tail; opts.onText?.(tail)
      return { text, steps, toolCalls, tools, stoppedByLimit: true }
    }

    const blocks = message.content.filter((b): b is ToolUseBlock => b.type === 'tool_use')
    toolCalls += blocks.length
    tools.push(...blocks.map(b => b.name))
    opts.onTools?.(blocks.map(b => b.name))

    const results = await Promise.all(blocks.map(async (block) => {
      const input = block.input as Record<string, unknown>
      const own = await executeAssistantKnowledgeTool(block.name, input, opts.service, { dryRun: opts.dryRun })
      return {
        type: 'tool_result' as const,
        tool_use_id: block.id,
        content: own ?? await executeTool(block.name, input, opts.userDb),
      }
    }))

    currentMessages = [
      ...currentMessages,
      { role: 'assistant', content: message.content },
      { role: 'user', content: results },
    ]
  }
  return { text, steps: steps + 1, toolCalls, tools, stoppedByLimit: false }
}
