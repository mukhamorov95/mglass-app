// Прогон Ивана на наборе переписок: каждый случай через текущий промпт и модель,
// оценка жёсткими правилами (grade.ts). Стоит денег — по умолчанию не больше 30 случаев.
//
//   npx tsx --tsconfig tsconfig.json scripts/evals/ivan/run.ts            — seed + local, до 30
//   npx tsx --tsconfig tsconfig.json scripts/evals/ivan/run.ts --limit 80
//   npx tsx --tsconfig tsconfig.json scripts/evals/ivan/run.ts --seed     — только seed (8 случаев)
//
// Итог печатается таблицей; подробности — scripts/evals/ivan/results/<дата>.json (в .gitignore).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { loadEnv } from './env'
import { gradeTurn, score, type IvanCase, type RuleResult } from './grade'

const env = loadEnv()
const args = process.argv.slice(2)
const limit = Number(args[args.indexOf('--limit') + 1]) || 30
const seedOnly = args.includes('--seed')

function readCases(path: string): IvanCase[] {
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8').split('\n').filter(l => l.trim()).map(l => JSON.parse(l) as IvanCase)
}

async function main() {
  // Импорт после loadEnv: рантайм читает ANTHROPIC_API_KEY при вызове.
  const { runAvitoManager } = await import('@/lib/ai-tools/avitoManagerRuntime')
  const { loadBotKnowledge } = await import('@/lib/knowledge/aiKnowledge')
  const { AI_MODELS } = await import('@/lib/aiModels')

  const dir = 'scripts/evals/ivan'
  const cases = [...readCases(`${dir}/cases.jsonl`), ...(seedOnly ? [] : readCases(`${dir}/cases.local.jsonl`))].slice(0, limit)
  const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)
  const knowledge = await loadBotKnowledge(sb)
  console.log(`Иван на ${AI_MODELS.flagship}: ${cases.length} случаев, база знаний ${knowledge.length} симв.`)

  const rows: { id: string; note?: string; reply: string; results: RuleResult[] }[] = []
  for (let i = 0; i < cases.length; i += 3) {
    const batch = cases.slice(i, i + 3)
    const done = await Promise.all(batch.map(async c => {
      try {
        const turn = await runAvitoManager(c.history, {}, { knowledge })
        return { id: c.id, note: c.note, reply: turn.reply, results: gradeTurn(c, turn, knowledge) }
      } catch (e) {
        return { id: c.id, note: c.note, reply: '', results: [{ rule: 'ответ получен', ok: false, why: e instanceof Error ? e.message : String(e) }] }
      }
    }))
    rows.push(...done)
    process.stdout.write('.')
  }
  console.log()

  const s = score(rows.map(r => r.results))
  console.log(`\nЖёсткие правила: ${s.rulesOk}/${s.rulesAll} (${s.pct}%) · без единого провала: ${s.perfect}/${s.cases}\n`)
  const byRule = new Map<string, { ok: number; all: number }>()
  for (const r of rows.flatMap(x => x.results)) {
    const v = byRule.get(r.rule) ?? { ok: 0, all: 0 }
    v.all++; if (r.ok) v.ok++
    byRule.set(r.rule, v)
  }
  for (const [rule, v] of byRule) console.log(`${v.ok === v.all ? '✓' : '✗'} ${rule}: ${v.ok}/${v.all}`)
  const fails = rows.filter(r => r.results.some(x => !x.ok))
  if (fails.length) {
    console.log('\nПровалы:')
    for (const f of fails.slice(0, 15)) {
      console.log(`— ${f.id}${f.note ? ` (${f.note})` : ''}: ${f.results.filter(x => !x.ok).map(x => `${x.rule}${x.why ? ` — ${x.why}` : ''}`).join('; ')}`)
    }
  }
  mkdirSync(`${dir}/results`, { recursive: true })
  const file = `${dir}/results/${new Date().toISOString().slice(0, 16).replace(':', '')}.json`
  writeFileSync(file, JSON.stringify({ model: AI_MODELS.flagship, score: s, rows }, null, 1))
  console.log(`\nПодробно: ${file}`)
}

main().catch(e => { console.error(e); process.exit(1) })
