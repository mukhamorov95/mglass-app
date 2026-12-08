// Коннектор базы продаж (MCP, Streamable HTTP без сессий) для проекта claude.ai
// «Менеджер по продажам». База /ai/knowledge — единственный источник правды по
// продажам; агент проекта её читает и ПРЕДЛАГАЕТ правила. Предложение попадает во
// вкладку «Чего не знает» на /ai/knowledge и становится правилом только после того,
// как владелец его примет. Прямой записи в базу у коннектора нет.

import type { SupabaseClient } from '@supabase/supabase-js'
import { timingSafeEqual } from 'node:crypto'
import { KNOWLEDGE_CATEGORIES, isKnowledgeCategory, normalizeGapQuestion } from './aiKnowledge'
import { formatKnowledgeForAssistant } from './assistantKnowledge'
import { anonymize } from './anonymize'

export const SALES_MCP_SOURCE = 'проект «Менеджер по продажам»'
const PROTOCOL = '2025-06-18'

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> }
type Row = { category: string; title: string; content: string; source?: string | null }

export function tokenOk(given: string, expected: string | undefined): boolean {
  if (!expected || expected.length < 24) return false
  const a = Buffer.from(given), b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

const cats = KNOWLEDGE_CATEGORIES.map(c => c.key)

export const SALES_TOOLS = [
  {
    name: 'get_sales_rules',
    description: 'Вся база продаж M-Glass (главный источник правды: опыт менеджеров, условия, ответы на возражения, ошибки). Без category — все разделы. Читай перед любым ответом про продажи.',
    inputSchema: { type: 'object', properties: { category: { type: 'string', enum: cats, description: 'Раздел базы (необязательно)' } } },
  },
  {
    name: 'search_sales_rules',
    description: 'Найти правила базы продаж по словам (например «скидка», «герметичность», «дизайнер»).',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
  },
  {
    name: 'propose_sales_rule',
    description: 'Предложить новое правило или правку существующего. В базу попадёт только после одобрения владельца на /ai/knowledge. Без имён, телефонов и адресов клиентов.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: cats },
        title: { type: 'string', description: 'Короткий заголовок правила' },
        content: { type: 'string', description: 'Текст правила' },
        reason: { type: 'string', description: 'Почему: откуда взято, что исправляет' },
      },
      required: ['category', 'title', 'content'],
    },
  },
  {
    name: 'list_open_questions',
    description: 'Вопросы, на которые в базе продаж нет ответа (их записали ассистенты и Иван). Помогает понять, что дописать.',
    inputSchema: { type: 'object', properties: {} },
  },
]

async function rules(db: SupabaseClient): Promise<Row[]> {
  const { data, error } = await db.from('ai_knowledge').select('category,title,content,source')
    .eq('active', true).eq('for_assistant', true).order('category').order('sort_order').order('id')
  if (error) throw new Error(error.message)
  return (data ?? []) as Row[]
}

export function searchRows(rows: Row[], query: string): Row[] {
  const words = query.toLowerCase().split(/\s+/).filter(w => w.length > 2).map(w => w.slice(0, Math.max(4, w.length - 2)))
  if (!words.length) return []
  return rows
    .map(r => ({ r, hits: words.filter(w => `${r.title} ${r.content}`.toLowerCase().includes(w)).length }))
    .filter(x => x.hits > 0).sort((a, b) => b.hits - a.hits).slice(0, 15).map(x => x.r)
}

async function callTool(db: SupabaseClient, name: string, args: Record<string, unknown>): Promise<string> {
  switch (name) {
    case 'get_sales_rules': {
      const all = await rules(db)
      const rows = isKnowledgeCategory(args.category) ? all.filter(r => r.category === args.category) : all
      return formatKnowledgeForAssistant(rows as never) || 'В этом разделе пока пусто.'
    }
    case 'search_sales_rules': {
      const found = searchRows(await rules(db), String(args.query ?? ''))
      return found.length ? formatKnowledgeForAssistant(found as never) : 'Ничего не нашлось. Попробуй другие слова или get_sales_rules.'
    }
    case 'propose_sales_rule': {
      if (!isKnowledgeCategory(args.category)) return 'Неизвестный раздел. Разделы: ' + cats.join(', ')
      const title = anonymize(String(args.title ?? '')).trim().slice(0, 200)
      const content = anonymize(String(args.content ?? '')).trim().slice(0, 1500)
      if (title.length < 3 || content.length < 10) return 'Нужны заголовок и текст правила.'
      const label = KNOWLEDGE_CATEGORIES.find(c => c.key === args.category)?.label
      const reason = args.reason ? ` Почему: ${anonymize(String(args.reason)).slice(0, 300)}` : ''
      const question = normalizeGapQuestion(`Предложение правила [${label}] «${title}»: ${content}${reason}`.slice(0, 300))
      const { error } = await db.from('ai_knowledge_gaps').insert({ question, source: 'sales-project' })
      if (error) throw new Error(error.message)
      return 'Предложение записано. Владелец увидит его на /ai/knowledge во вкладке «Чего не знает» и решит, добавлять ли.'
    }
    case 'list_open_questions': {
      const { data, error } = await db.from('ai_knowledge_gaps').select('question,source,created_at')
        .eq('status', 'open').order('created_at', { ascending: false }).limit(50)
      if (error) throw new Error(error.message)
      return (data ?? []).map(g => `- ${g.question} (${g.source}, ${String(g.created_at).slice(0, 10)})`).join('\n') || 'Открытых вопросов нет.'
    }
  }
  throw new Error(`Нет инструмента ${name}`)
}

// Один JSON-RPC запрос → ответ (null — уведомление, ответа не нужно).
export async function handleRpc(db: SupabaseClient, msg: Rpc): Promise<object | null> {
  const id = msg.id ?? null
  const ok = (result: object) => ({ jsonrpc: '2.0', id, result })
  const fail = (code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } })
  if (msg.id === undefined) return null
  switch (msg.method) {
    case 'initialize':
      return ok({
        protocolVersion: typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: { name: 'mglass-sales', version: '1.0.0' },
        instructions: 'База продаж M-Glass из mGlass App — главный источник правды по продажам. Перед ответом про продажи читай get_sales_rules или search_sales_rules. Новое правило или правку — только через propose_sales_rule: в базу оно попадёт после одобрения владельца. Цены изделий не придумывай — их считает калькулятор приложения.',
      })
    case 'ping': return ok({})
    case 'tools/list': return ok({ tools: SALES_TOOLS })
    case 'tools/call': {
      const name = String(msg.params?.name ?? '')
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>
      try {
        return ok({ content: [{ type: 'text', text: await callTool(db, name, args) }] })
      } catch (e) {
        return ok({ isError: true, content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }] })
      }
    }
    default: return fail(-32601, `Метод не поддерживается: ${msg.method}`)
  }
}
