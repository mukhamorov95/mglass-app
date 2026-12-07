// Прогон «разбор → смета» по настоящим обращениям (проверка этапа С3).
// Настоящие материалы и ставки из Supabase, тот же calcItem, что у менеджера.
// Ничего не пишет и никому не отправляет.
//   npx tsx --tsconfig tsconfig.json scripts/b2b/quote-run.ts
import { existsSync, readFileSync } from 'fs'
import { dirname, join, resolve } from 'path'
import { createClient } from '@supabase/supabase-js'
import { parseSpec } from '@/lib/b2b/parseSpec'
import { quote } from '@/lib/b2b/quoter'
import { loadB2BRates } from '@/lib/b2b/rates'
import { loadB2BMaterials } from '@/lib/b2b/loadMaterials'

let dir = resolve('.')
for (;;) {
  const p = join(dir, '.env.local')
  if (existsSync(p)) {
    for (const l of readFileSync(p, 'utf8').split('\n')) {
      const m = /^([A-Z0-9_]+)=(.*)$/.exec(l.trim())
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, '')
    }
    break
  }
  const up = dirname(dir); if (up === dir) break; dir = up
}

const money = (n: number) => n.toLocaleString('ru-RU') + ' ₽'

async function main() {
  const svc = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const [{ materials, withoutPrice }, { rates, missing }, { data: inq }] = await Promise.all([
    loadB2BMaterials(svc),
    loadB2BRates(svc),
    svc.from('b2b_inquiries').select('id, request').eq('source', 'avito').order('id'),
  ])
  console.log(`материалов ${materials.length}, из них без продажной цены ${withoutPrice.length}`)
  console.log(`ставок не хватает: ${missing.length ? missing.join(', ') : 'нет'}`)

  const tally = { quote: 0, incomplete: 0, refused: 0, doubt: 0, empty: 0 }
  for (const row of (inq ?? []) as { id: number; request: string | null }[]) {
    const text = (row.request ?? '').replace(/\s+/g, ' ').trim()
    const p = parseSpec(text, row.id)
    if (p.nothingToParse) { tally.empty++; continue }
    if (p.doubts.length) {
      tally.doubt++
      console.log(`\n#${row.id} СОМНЕНИЯ: ${p.doubts.join('; ')}`)
      console.log(`  клиент: ${text.slice(0, 100)}`)
      continue
    }
    const r = quote(p.spec, { materials, rates })
    tally[r.kind === 'quote' ? 'quote' : r.kind === 'refused' ? 'refused' : 'incomplete']++
    console.log(`\n#${row.id} ${r.kind.toUpperCase()}`)
    console.log(`  клиент: ${text.slice(0, 100)}`)
    if (r.kind === 'quote') {
      for (const l of r.lines) console.log(`    ${l.n}. ${l.title} × ${l.quantity} = ${money(l.total)}  [${l.included.join(', ')}]`)
      console.log(`    ИТОГО ${money(r.total)}`)
      for (const a of r.assumptions) console.log(`    допущение: ${a}`)
      for (const q of r.questions) console.log(`    вопрос: ${q}`)
    }
    if (r.kind === 'refused') for (const x of r.reasons) console.log(`    отказ: ${x.why}${x.instead ? ` → ${x.instead}` : ''}`)
    if (r.kind === 'incomplete') console.log(`    спросить: ${r.questions.join(' | ')}`)
  }
  console.log(`\n=== смета ${tally.quote}, вопрос ${tally.incomplete}, отказ ${tally.refused}, сомнения ${tally.doubt}, пусто ${tally.empty} ===`)
}
main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
