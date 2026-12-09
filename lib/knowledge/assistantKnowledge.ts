// «Мозг» Ассистента менеджера: та же таблица ai_knowledge, что у бота Авито, но
// ассистент читает больше — и внутренние записи (for_bot = false: скидки,
// бонусы дизайнерам, ошибки, которых избегать), и опыт менеджеров из переписок.
// Клиенту бот Авито этого не скажет: у него свой фильтр for_bot.
//
// Пополнение — на экране /ai/knowledge (владелец) и через пробелы: когда ассистент
// не знает ответа, он записывает вопрос в ai_knowledge_gaps (source = 'assistant'),
// владелец отвечает — ответ становится записью базы и через минуту у ассистента.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Tool } from '@anthropic-ai/sdk/resources/messages/messages'
import { KNOWLEDGE_CATEGORIES, recordKnowledgeGap, type KnowledgeItem } from './aiKnowledge'
import { anonymize } from './anonymize'

// Потолок блока: база едет в каждый ответ (под кэшем, но всё же).
const ASSISTANT_BLOCK_LIMIT = 32000

type Row = Pick<KnowledgeItem, 'category' | 'title' | 'content'> & { source?: string | null }

export function formatKnowledgeForAssistant(items: Row[]): string {
  if (!items.length) return ''
  const parts: string[] = []
  let size = 0
  for (const cat of KNOWLEDGE_CATEGORIES) {
    const rows = items.filter(i => i.category === cat.key)
    if (!rows.length) continue
    const lines: string[] = [`## ${cat.label}`]
    for (const r of rows) {
      const line = `- ${r.title}: ${r.content.trim()}`
      if (size + line.length > ASSISTANT_BLOCK_LIMIT) break
      lines.push(line)
      size += line.length
    }
    if (lines.length > 1) parts.push(lines.join('\n'))
    if (size >= ASSISTANT_BLOCK_LIMIT) break
  }
  return parts.join('\n\n')
}

let memo: { at: number; rows: Row[] } | null = null
const MEMO_MS = 60_000

// exclude — разделы, которые этому читателю не нужны. Черновик КП для клиента
// не берёт «Сметы»: там себестоимость, ей не место в тексте для клиента.
export async function loadAssistantKnowledge(service: SupabaseClient, opts: { exclude?: string[] } = {}): Promise<string> {
  const pick = (rows: Row[]) => formatKnowledgeForAssistant(opts.exclude?.length ? rows.filter(r => !opts.exclude!.includes(r.category)) : rows)
  if (memo && Date.now() - memo.at < MEMO_MS) return pick(memo.rows)
  try {
    const { data, error } = await service.from('ai_knowledge')
      .select('category,title,content,source')
      .eq('active', true).eq('for_assistant', true)
      .order('category').order('sort_order').order('id')
    if (error) return memo ? pick(memo.rows) : ''
    memo = { at: Date.now(), rows: (data ?? []) as Row[] }
    return pick(memo.rows)
  } catch {
    return memo ? pick(memo.rows) : ''
  }
}

export function knowledgeSystemBlock(knowledge: string): string {
  if (!knowledge) return ''
  return `═══════════════════════════════════
БАЗА ЗНАНИЙ КОМАНДЫ (опыт менеджеров, факты, правила)
═══════════════════════════════════

Это проверенное знание компании: опираешься на него раньше общих советов.
Если в базе есть ответ — отвечай по базе. Если базы не хватает — так и скажи
менеджеру («в базе этого нет, уточни у конструктора/руководителя») и вызови
note_knowledge_gap, чтобы владелец дописал ответ. Не выдумывай технические
возможности: «да, сделаем» без опоры на базу — ошибка, из-за которой уже
переделывали заказы после оплаты.

${knowledge}`
}

// Инструмент пополнения памяти: пишет только в нашу таблицу пробелов, наружу — ничего.
export const ASSISTANT_KNOWLEDGE_TOOLS: Tool[] = [
  {
    name: 'note_knowledge_gap',
    description: 'Записать вопрос, на который в базе знаний нет ответа (технический, про условия, про цены услуг). Владелец увидит его в /ai/knowledge → «Пробелы» и допишет ответ. Вызывай, когда честно не знаешь, а не на каждый вопрос.',
    input_schema: {
      type: 'object',
      properties: {
        question: { type: 'string', description: 'Вопрос коротко, без имён и телефонов клиента' },
      },
      required: ['question'],
    },
  },
]

export async function executeAssistantKnowledgeTool(
  name: string, input: Record<string, unknown>, service: SupabaseClient, opts: { dryRun?: boolean } = {},
): Promise<string | null> {
  if (name !== 'note_knowledge_gap') return null
  const q = typeof input.question === 'string' ? input.question : ''
  if (q.trim().length < 3) return 'Пустой вопрос — не записал.'
  if (!opts.dryRun) await recordKnowledgeGap(service, { question: anonymize(q), source: 'assistant' })
  return 'Записал вопрос в пробелы базы знаний — владелец допишет ответ.'
}

// Для остальных агентов продаж (КП, разбор звонков): та же база — единый источник
// правды по продажам. Без инструмента пробелов: эти агенты работают за один вызов.
export function salesRulesBlock(knowledge: string, purpose: string): string {
  if (!knowledge) return ''
  return `\n\nПРАВИЛА ПРОДАЖ M-GLASS (база знаний /ai/knowledge — главный источник; ${purpose}).
Где база расходится с общими представлениями о продажах — прав база. Внутренние
правила (скидки, бонусы, ошибки менеджеров) клиенту не пересказывай.

${knowledge}`
}
