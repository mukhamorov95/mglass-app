// Цены «от» для сайта зеркал — кодом «Расчёта» (lib/mirror/mirrorCost) на живых справочниках.
// Запуск из mglass-app: npx tsx scripts/site-zerkala-prices.ts [--write]
// Без --write печатает разбор; с --write пишет sites/zerkala/content/prices.generated.ts.
// Себестоимость остаётся в консоли: репозиторий сайта публичный, в файл идут только цены.
import { config } from 'dotenv'
import { writeFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { loadMirrorPricingData, mirrorCost, mirrorLaborRows, type MirrorCostRequest } from '../lib/mirror/mirrorCost'
import { calcFinancialModel } from '../lib/pricing/financialModel'

config({ path: '.env.local' })

const ALL = { top: true, bottom: true, left: true, right: true }
// Витрина — решение 1 маршрута (владелец 08.12: «цены от напиши сам»): ходовые размеры,
// серебро 4 мм, без доставки и монтажа. Фронтальная подсветка не идёт: у пескоструя
// нет цены в справочнике подсветки, расчёт неполный.
const CONFIGS: { key: string; label: string; req: MirrorCostRequest }[] = [
  { key: 'plain600x800', label: 'зеркало 600 × 800 мм без подсветки',
    req: { width: 600, height: 800, thickness: 4, materialName: 'Серебро', lightMode: 'none' } },
  { key: 'aura600x800', label: 'зеркало 600 × 800 мм с подсветкой-аурой и сенсорным выключателем',
    req: { width: 600, height: 800, thickness: 4, materialName: 'Серебро', lightMode: 'aura', sides: ALL, voltage: 24, control: 'sensor' } },
  { key: 'full600x1800', label: 'зеркало 600 × 1800 мм в полный рост без подсветки',
    req: { width: 600, height: 1800, thickness: 4, materialName: 'Серебро', lightMode: 'none' } },
]

const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) throw new Error('нет NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY в .env.local')
const svc = createClient(url, key, { auth: { persistSession: false } })

async function main() {

const data = await loadMirrorPricingData(svc)
const { data: mats, error } = await svc.from('materials').select('name, cost_price, active')
if (error) throw new Error(`materials: ${error.message}`)

const out: Record<string, { from: number; engine: number; label: string }> = {}
let financeSource = ''
for (const c of CONFIGS) {
  const { quote, finance, mirrorSource } = mirrorCost(data, c.req)
  const labor = mirrorLaborRows(mats ?? [], c.req.lightMode !== 'none')
  if (!quote.complete || labor.missing.length) {
    throw new Error(`${c.key}: расчёт неполный — ${[...quote.missing.map(m => `${m.label} (${m.reason})`), ...labor.missing].join('; ')}`)
  }
  const direct = quote.directCost + labor.cost
  const fin = calcFinancialModel({ directCost: direct, marginPercent: finance.marginPct, taxPercent: finance.taxPct })
  if (!fin) throw new Error(`${c.key}: финмодель не посчиталась`)
  const engine = Math.round(fin.basePrice)
  out[c.key] = { from: Math.ceil(engine / 100) * 100, engine, label: c.label }
  financeSource = `${finance.source}: маржа ${finance.marginPct}%, налог ${finance.taxPct}%`
  console.log(`\n${c.key} — ${c.label} (${mirrorSource})`)
  console.log(`  зеркало ${quote.glassCost} ₽`)
  for (const l of quote.lines) console.log(`  ${l.label}: ${l.qty} ${l.unit} × ${l.unitPrice} = ${l.total} ₽`)
  for (const l of labor.rows) console.log(`  ${l.label}: ${l.cost} ₽`)
  console.log(`  себестоимость ${direct} ₽ → цена ${engine} ₽ → «от» ${out[c.key].from} ₽ (${financeSource})`)
}

if (process.argv.includes('--write')) {
  const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' })
  const body = Object.entries(out)
    .map(([k, v]) => `  ${k}: { from: ${v.from}, engine: ${v.engine}, label: ${JSON.stringify(v.label)} },`).join('\n')
  writeFileSync('sites/zerkala/content/prices.generated.ts',
`// Сгенерировано: npx tsx scripts/site-zerkala-prices.ts --write (из mglass-app). Руками не править.
// Цена = себестоимость «Расчёта» (lib/mirror/mirrorCost) + сборка и комплектующие из materials,
// делённая на (1 − маржа − налог); ${financeSource}. Серебро 4 мм, без доставки и монтажа.
// engine — цена до рубля, from — она же, округлённая вверх до 100 ₽ для витрины.
export const PRICES_COMPUTED_AT = "${day}";

export const PRICES = {
${body}
} as const;

export type PriceKey = keyof typeof PRICES;
`)
  console.log(`\nзаписано sites/zerkala/content/prices.generated.ts (${day})`)
}
}

main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
