// Сбор случаев для прогона Ивана из реальных переписок Авито за последние N дней.
// Случай = история до сообщения клиента, на которое Иван ответил. Пишет в
// scripts/evals/ivan/cases.local.jsonl (в .gitignore: там слова клиентов), без дублей.
//
//   npx tsx --tsconfig tsconfig.json scripts/evals/ivan/collect.ts --days 7

import { existsSync, readFileSync, appendFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { loadEnv } from './env'
import type { IvanCase } from './grade'

const env = loadEnv()
const args = process.argv.slice(2)
const days = Number(args[args.indexOf('--days') + 1]) || 7
const OUT = 'scripts/evals/ivan/cases.local.jsonl'

// Телефоны и почты из текста клиента — вон: в случае они не нужны.
const scrub = (t: string) => t
  .replace(/(\+7|8)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}/g, '+7 900 000-00-00')
  .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, 'mail@example.com')

async function main() {
  const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const { data: leads } = await sb.from('crm_leads').select('id').eq('source', 'avito').gte('created_at', since).limit(300)
  const have = new Set(existsSync(OUT) ? readFileSync(OUT, 'utf8').split('\n').filter(Boolean).map(l => (JSON.parse(l) as IvanCase).id) : [])
  let added = 0
  for (const { id } of (leads ?? []) as { id: number }[]) {
    const { data: evs } = await sb.from('crm_lead_events').select('id, text').eq('lead_id', id).eq('kind', 'message').order('id').limit(60)
    const msgs = ((evs ?? []) as { id: number; text: string }[]).map(e => e.text.startsWith('БОТ: ')
      ? { from: 'manager' as const, text: e.text.slice(5), id: e.id }
      : { from: 'client' as const, text: scrub(e.text.replace(/^КЛИЕНТ: /, '')), id: e.id })
    for (let i = 1; i < msgs.length; i++) {
      if (msgs[i].from !== 'manager' || msgs[i - 1].from !== 'client') continue
      const caseId = `lead${id}-ev${msgs[i - 1].id}`
      if (have.has(caseId)) continue
      const c: IvanCase = { id: caseId, history: msgs.slice(0, i).map(({ from, text }) => ({ from, text })) }
      appendFileSync(OUT, JSON.stringify(c) + '\n')
      have.add(caseId)
      added++
    }
  }
  console.log(`Добавлено случаев: ${added}. Всего в ${OUT}: ${have.size}`)
}

main().catch(e => { console.error(e); process.exit(1) })
