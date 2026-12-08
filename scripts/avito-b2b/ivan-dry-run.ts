// Холостой прогон Ивана по настоящим чатам: что он ответил бы, будь он включён.
// Клиенту НИЧЕГО не отправляется — только печать в консоль.
//
// Запуск: npx tsx --tsconfig tsconfig.json scripts/avito-b2b/ivan-dry-run.ts <файл.json>
// Файл — массив { name, client: string[] } с репликами клиента ДО первого ответа
// менеджера: именно на этом месте в разговоре и ответил бы бот. Переписка клиентов
// в репозиторий не кладётся: файл берётся снаружи (scratchpad), путь — аргументом.
//
// Воспроизводит порядок вебхука app/api/avito/webhook/route.ts: база знаний из
// ai_knowledge → runAvitoManager → decideNextAction (код, не модель) → handoffReply.
import { existsSync, readFileSync } from 'fs'
import { dirname, join, resolve } from 'path'
import { createClient } from '@supabase/supabase-js'
import { runAvitoManager, handoffReply, type DialogMsg } from '@/lib/ai-tools/avitoManagerRuntime'
import { decideNextAction } from '@/lib/avito/dispatcher'
import { loadBotKnowledge } from '@/lib/knowledge/aiKnowledge'

function findEnv(): string | null {
  let dir = resolve('.')
  for (;;) {
    const p = join(dir, '.env.local')
    if (existsSync(p)) return p
    const up = dirname(dir)
    if (up === dir) return null
    dir = up
  }
}
const envPath = findEnv()
if (envPath) {
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, '')
  }
}

type Chat = { name: string; client: string[] }

async function main() {
  const file = process.argv[2]
  if (!file) throw new Error('нужен путь к json с чатами')
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('нет ANTHROPIC_API_KEY — прогон не проверен, а не «всё хорошо»')
  const chats = JSON.parse(readFileSync(file, 'utf8')) as Chat[]

  const svc = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const knowledge = await loadBotKnowledge(svc)
  console.log(`База знаний: ${knowledge.length} символов. Чатов: ${chats.length}.`)
  if (!knowledge) console.log('ВНИМАНИЕ: база пуста — бот не назовёт ни одного факта')

  for (const chat of chats) {
    const history: DialogMsg[] = chat.client.map(text => ({ from: 'client' as const, text }))
    console.log(`\n${'='.repeat(70)}\n${chat.name}`)
    console.log(`Клиент: ${chat.client.join(' | ').slice(0, 300)}`)
    try {
      const turn = await runAvitoManager(history, {}, { knowledge })
      const d = decideNextAction(turn.flags)
      // Как в вебхуке: хвост «передаю менеджеру» добавляется только при передаче, а не
      // при дисквалификации — иначе отказ «не наш профиль» заканчивался бы просьбой
      // оставить телефон. Условие скопировано из app/api/avito/webhook/route.ts.
      const handoff = d.action === 'handoff' || d.action === 'close_measure' || turn.needs_human
      const reply = handoff ? handoffReply(turn.reply, !!turn.extracted.phone, d.action === 'close_measure') : turn.reply
      console.log(`ИВАН: ${reply}`)
      console.log(`  лимит ${turn.budget} симв., сокращение: ${turn.shortened}`)
      console.log(`  действие кода: ${d.action} (${d.reason}); нужен человек: ${turn.needs_human}`)
      console.log(`  флаги: ${Object.keys(turn.flags).join(', ') || '—'}`)
      console.log(`  страж цен вырезал: ${turn.price_guard_hits ?? 0}; пробел знаний: ${turn.knowledge_gap ?? '—'}`)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      console.log(`  ОШИБКА: ${msg}`)
      // Ошибка доступа останавливает весь прогон: повтор её не исправит.
      if (/billing|credit balance|authentication/i.test(msg)) { console.log('Останов: ошибка доступа к API.'); break }
    }
  }
}

main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
