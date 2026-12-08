// Выгрузка переписок одного менеджера для пополнения базы знаний ассистента.
// Собирает чаты из Wazzup (наши исходящие — wazzup_outgoing_messages, входящие
// клиентов — avito_messages_raw, по chat_id), обезличивает (lib/knowledge/anonymize)
// и пишет в scripts/knowledge/out/ (в .gitignore — наружу не уходит).
//
//   npx tsx --tsconfig tsconfig.json scripts/knowledge/export-manager-dialogs.ts --manager Александра
//   ... --manager Яна --since 2026-11-01
//
// Дальше: прочитать выгрузку (человеком или моделью), обобщить в записи базы —
// раздел, заголовок, правило без имён и адресов — и добавить на /ai/knowledge или
// миграцией, как supabase/migrations/20261213_ai_knowledge_assistant.sql.
// Ситуации, где ассистент ошибся, — в scripts/evals/manager-assistant/cases.jsonl.

import { mkdirSync, writeFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { loadEnv } from '../evals/ivan/env'
import { anonymize } from '@/lib/knowledge/anonymize'

const env = loadEnv()
const args = process.argv.slice(2)
const arg = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined)
const manager = arg('--manager')
const since = arg('--since') ?? '2026-01-01'
if (!manager) { console.error('Нужно --manager <имя, как в Wazzup>'); process.exit(1) }

type Msg = { chat: string; at: string; who: 'М' | 'К'; text: string }

async function pageAll<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q(from, from + 999)
    if (error) throw error
    out.push(...(data ?? []))
    if (!data || data.length < 1000) return out
  }
}

async function main() {
  const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)
  const own = await pageAll<{ chat_id: string; sent_at: string; text: string | null }>((a, b) =>
    sb.from('wazzup_outgoing_messages').select('chat_id,sent_at,text')
      .eq('author_name', manager).gte('sent_at', since).not('text', 'is', null).order('sent_at').range(a, b))
  const chats = [...new Set(own.map(m => m.chat_id))]
  const incoming: { chat_id: string; received_at: string; text: string | null }[] = []
  for (let i = 0; i < chats.length; i += 100) {
    incoming.push(...await pageAll<{ chat_id: string; received_at: string; text: string | null }>((a, b) =>
      sb.from('avito_messages_raw').select('chat_id,received_at,text')
        .in('chat_id', chats.slice(i, i + 100)).eq('direction', 'incoming').not('text', 'is', null).order('received_at').range(a, b)))
  }

  const msgs: Msg[] = [
    ...own.map(m => ({ chat: m.chat_id, at: m.sent_at, who: 'М' as const, text: m.text ?? '' })),
    ...incoming.map(m => ({ chat: m.chat_id, at: m.received_at, who: 'К' as const, text: m.text ?? '' })),
  ].sort((x, y) => x.at.localeCompare(y.at))

  // chat_id наружу не выносим — только порядковый номер чата.
  const byChat = new Map<string, Msg[]>()
  for (const m of msgs) byChat.set(m.chat, [...(byChat.get(m.chat) ?? []), m])
  const blocks = [...byChat.values()]
    .sort((a, b) => b.length - a.length)
    .map((list, i) => [`## Чат ${i + 1} (${list.length} сообщ.)`,
      ...list.map(m => `${m.who}: ${anonymize(m.text).replace(/\s+/g, ' ').slice(0, 600)}`)].join('\n'))

  mkdirSync('scripts/knowledge/out', { recursive: true })
  const file = `scripts/knowledge/out/${manager}-${new Date().toISOString().slice(0, 10)}.md`
  writeFileSync(file, `# Переписки: ${manager}, с ${since}\nМ — менеджер, К — клиент. Обезличено.\n\n${blocks.join('\n\n')}\n`)
  console.log(`${byChat.size} чатов, ${own.length} сообщений менеджера, ${incoming.length} клиентов → ${file}`)
}

main().catch(e => { console.error(e); process.exit(1) })
