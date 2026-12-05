// Прогон разборщика по настоящим обращениям (проверка этапа С2).
// Читает заявки из Supabase, печатает таблицу «что написал клиент → что понял разбор».
// Ничего не пишет и никому не отправляет. Запуск:
//   npx tsx --tsconfig tsconfig.json scripts/b2b/parse-run.ts
import { existsSync, readFileSync } from 'fs'
import { dirname, join, resolve } from 'path'
import { createClient } from '@supabase/supabase-js'
import { parseSpec } from '@/lib/b2b/parseSpec'
import { specGaps, specReady, GAP_LABEL, withDefaults } from '@/lib/b2b/quoteSpec'

let dir = resolve('.')
for (;;) {
  const p = join(dir, '.env.local')
  if (existsSync(p)) {
    for (const line of readFileSync(p, 'utf8').split('\n')) {
      const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, '')
    }
    break
  }
  const up = dirname(dir); if (up === dir) break; dir = up
}

async function main() {
  const svc = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const { data, error } = await svc.from('b2b_inquiries')
    .select('id, request').eq('source', 'avito').order('id')
  if (error) throw new Error(error.message)

  let ready = 0, empty = 0
  const rows = (data ?? []) as { id: number; request: string | null }[]
  for (const r of rows) {
    const text = (r.request ?? '').replace(/\s+/g, ' ').trim()
    const p = parseSpec(text, r.id)
    const gaps = specGaps(p.spec)
    const ok = specReady(p.spec) && !p.doubts.length
    if (ok) ready++
    if (p.nothingToParse) empty++
    const pos = p.spec.lines.map(l => {
      const d = withDefaults(l)
      const size = d.widthMm && d.heightMm ? `${d.widthMm.value}×${d.heightMm.value}` : '—'
      const th = d.thicknessMm ? `${d.thicknessMm.value}мм` : '—'
      const q = d.quantity ? `${d.quantity.value}шт${d.quantity.origin === 'default' ? '*' : ''}` : '—'
      return `${d.material?.value ?? '—'} ${th} ${size} ${q}`
    }).join(' | ')
    console.log(`\n#${r.id} ${ok ? 'ГОТОВО' : p.nothingToParse ? 'пусто' : 'не хватает: ' + gaps.map(g => GAP_LABEL[g]).join(', ')}`)
    console.log(`  клиент: ${text.slice(0, 110)}`)
    if (pos) console.log(`  разбор: ${pos}`)
    if (p.doubts.length) console.log(`  СОМНЕНИЯ: ${p.doubts.join('; ')}`)
  }
  console.log(`\n=== всего ${rows.length}: готовых к просчёту ${ready}, без единой позиции ${empty} ===`)
}

main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
