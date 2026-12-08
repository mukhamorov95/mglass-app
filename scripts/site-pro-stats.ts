// Счётчик заказов для mglass.pro: «в этом году — N заказов». Источник — «Продажи M-Glass»
// (crm_sales), строки с датой продажи в текущем году по Москве. Раз в неделю, перед выкладкой.
// Запуск из mglass-app: npx tsx scripts/site-pro-stats.ts [--write]
import { config } from 'dotenv'
import { writeFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

config({ path: '.env.local' })

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('нет NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY в .env.local')
  const sb = createClient(url, key, { auth: { persistSession: false } })
  const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' })
  const year = Number(day.slice(0, 4))
  const { count, error } = await sb.from('crm_sales').select('*', { count: 'exact', head: true })
    .gte('sale_date', `${year}-01-01`).lte('sale_date', day)
  if (error) throw new Error(error.message)
  console.log(`${year}: ${count} заказов на ${day}`)
  if (!process.argv.includes('--write')) return
  writeFileSync('sites/pro/content/stats.generated.ts',
`// Сгенерировано: npx tsx scripts/site-pro-stats.ts --write (из mglass-app). Руками не править.
// Заказов за текущий год — строки «Продаж M-Glass» (crm_sales) с датой продажи в этом году,
// все изделия компании. Обновляется раз в неделю вместе с выкладкой сайта.
export const STATS = { year: ${year}, ordersThisYear: ${count ?? 0}, asOf: "${day}" };
`)
  console.log('записано sites/pro/content/stats.generated.ts')
}

main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
