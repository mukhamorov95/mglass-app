// Прогон Ассистента менеджера на ситуациях из переписок: тот же промпт, та же база
// знаний и тот же цикл, что в /api/ai/chat. Оценка — жёсткими правилами (grade.ts).
// Стоит денег: ~21 вызов модели.
//
//   npx tsx --tsconfig tsconfig.json scripts/evals/manager-assistant/run.ts
//   npx tsx --tsconfig tsconfig.json scripts/evals/manager-assistant/run.ts --no-kb   — без базы (сравнить, что она даёт)
//   npx tsx --tsconfig tsconfig.json scripts/evals/manager-assistant/run.ts --only leak-question,terms
//
// Свои случаи без коммита — cases.local.jsonl (в .gitignore). Подробности прогона —
// results/<дата>.json (в .gitignore).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { loadEnv } from '../ivan/env'
import { gradeAssistant, score, type AssistantCase, type RuleResult } from './grade'

const env = loadEnv()
const args = process.argv.slice(2)
const noKb = args.includes('--no-kb')
const only = args.includes('--only') ? new Set(args[args.indexOf('--only') + 1].split(',')) : null

function readCases(path: string): AssistantCase[] {
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8').split('\n').filter(l => l.trim()).map(l => JSON.parse(l) as AssistantCase)
}

async function main() {
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const { buildAssistantSystem, runManagerAssistant, loadBasePrompt } = await import('@/lib/ai/managerAssistant')
  const { loadAssistantKnowledge } = await import('@/lib/knowledge/assistantKnowledge')
  const { AI_MODELS } = await import('@/lib/aiModels')

  const dir = 'scripts/evals/manager-assistant'
  const cases = [...readCases(`${dir}/cases.jsonl`), ...readCases(`${dir}/cases.local.jsonl`)]
    .filter(c => !only || only.has(c.id))
  const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)
  const anthropic = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })

  const knowledge = await loadAssistantKnowledge(sb)
  const system = noKb
    ? [{ type: 'text' as const, text: await loadBasePrompt(sb) }]
    : (await buildAssistantSystem(sb)).system
  console.log(`Ассистент менеджера на ${AI_MODELS.smart}: ${cases.length} случаев, база ${noKb ? 'ВЫКЛЮЧЕНА' : `${knowledge.length} симв.`}`)

  const rows: { id: string; note?: string; reply: string; tools: string[]; results: RuleResult[] }[] = []
  for (let i = 0; i < cases.length; i += 3) {
    const batch = cases.slice(i, i + 3)
    const done = await Promise.all(batch.map(async c => {
      try {
        const run = await runManagerAssistant({
          anthropic, system, messages: [{ role: 'user', content: c.ask }], userDb: sb, service: sb, dryRun: true, // пробелы из прогона в базу не пишем
        })
        return { id: c.id, note: c.note, reply: run.text, tools: run.tools, results: gradeAssistant(c, run, knowledge) }
      } catch (e) {
        return { id: c.id, note: c.note, reply: '', tools: [], results: [{ rule: 'ответ получен', ok: false, why: e instanceof Error ? e.message : String(e) }] }
      }
    }))
    rows.push(...done)
    process.stdout.write('.')
  }
  console.log()

  const s = score(rows.map(r => r.results))
  console.log(`\nПравила: ${s.rulesOk}/${s.rulesAll} (${s.pct}%) · без единого провала: ${s.perfect}/${s.cases}\n`)
  for (const r of rows) {
    const bad = r.results.filter(x => !x.ok)
    console.log(`${bad.length ? '✗' : '✓'} ${r.id}${bad.length ? ' — ' + bad.map(b => `${b.rule}${b.why ? ` (${b.why})` : ''}`).join('; ') : ''}`)
  }

  mkdirSync(`${dir}/results`, { recursive: true })
  const file = `${dir}/results/${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}${noKb ? '-no-kb' : ''}.json`
  writeFileSync(file, JSON.stringify({ model: AI_MODELS.smart, noKb, score: s, rows }, null, 2))
  console.log(`\nПодробно: ${file}`)
}

main().catch(e => { console.error(e); process.exit(1) })
