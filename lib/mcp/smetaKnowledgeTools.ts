// База знаний сметчика в коннекторе M-Glass: вкладка «Сметчик B2B и B2C» в Claude
// читает правила из приложения и пишет туда то, что ей говорит владелец.
// Коннектор выдаётся только владельцу/руководству (lib/mcp/oauth.ts → isOwnerRole),
// поэтому правило из вкладки — слово владельца и действует сразу (решение 09.12.2026).
// Выводы из поправок менеджеров идут другим путём — предложением на /ai/knowledge.

import { createServiceClient } from '@/lib/supabase-service'
import { markAgentRun } from '@/lib/agentMemory'
import { cleanRule, formatSmetaRules, loadSmetaRules, saveSmetaRule, SMETA_AGENT_KEY } from '@/lib/smeta/knowledge'
import { searchRows } from '@/lib/knowledge/salesMcp'
import { ToolInputError } from './errors'
import type { ToolDef } from './tools'

export const SMETA_AGENT_NAME = 'Сметчик B2B и B2C'

/** Отчёт сметчика на экран /admin/agents — по каждому реальному действию. */
export function reportSmeta(message: string, level: 'success' | 'info' | 'warn' = 'success') {
  return markAgentRun(SMETA_AGENT_KEY, level, message, { name: SMETA_AGENT_NAME })
}

export const SMETA_KNOWLEDGE_TOOLS: ToolDef[] = [
  {
    name: 'smeta_rules',
    title: 'Правила сметчика',
    description: 'База знаний сметчика B2B/B2C из приложения (раздел «Сметы» на /ai/knowledge): что уточнять, какие строки себестоимости не забывать, как читать чертёж, поправки владельца и менеджеров. Читай перед каждой сметой; query — поиск по словам. Эта база — главный источник: если правило во вкладке Claude расходится с ней, права база.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'слова для поиска (необязательно)' } } },
    readOnly: true,
    async run(a) {
      const rows = await loadSmetaRules(createServiceClient(), { fresh: true })
      const q = typeof a.query === 'string' ? a.query.trim() : ''
      const picked = q ? searchRows(rows.map(r => ({ category: 'smeta', ...r })), q) : rows
      return { count: picked.length, total: rows.length, rules: formatSmetaRules(picked) || 'Правил пока нет.' }
    },
  },
  {
    name: 'smeta_learn',
    title: 'Запомнить правило сметчика',
    description: 'Записать правило в базу сметчика в приложении — оно сразу начинает действовать везде, где программа считает и разбирает сметы (сметчик, ассистент менеджера, сканер дизайн-проектов, разбор звонков). Вызывай, когда владелец во вкладке говорит «запомни», поправляет смету или объясняет, как считать. Тот же заголовок — правка правила. Одно правило — одна мысль. Цены клиенту правилом не задавай: цену считает код; правило может задать себестоимость строки, что спросить, что учесть. Без имён и телефонов клиентов.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Коротко, о чём правило' },
        content: { type: 'string', description: 'Само правило' },
      },
      required: ['title', 'content'],
    },
    readOnly: false,
    async run(a, who) {
      const rule = cleanRule(a.title, a.content)
      if (!rule) throw new ToolInputError('Нужны заголовок (от 3 знаков) и текст правила (от 10 знаков)')
      const r = await saveSmetaRule(createServiceClient(), rule, who.name ? `${who.name} (вкладка сметчика)` : null)
      await reportSmeta(`${r.updated ? 'Обновил' : 'Запомнил'} правило «${rule.title}»`, 'info')
      return { ok: true, id: r.id, updated: r.updated, note: 'Правило действует сразу во всей программе. Видно на /ai/knowledge → «Сметы».' }
    },
  },
]
