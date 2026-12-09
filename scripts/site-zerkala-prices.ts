// Цены «от» для сайта зеркал — кодом «Расчёта» (lib/mirror/mirrorCost) на живых справочниках.
// Запуск из mglass-app: npx tsx scripts/site-zerkala-prices.ts [--write]
// Без --write печатает разбор; с --write пишет sites/zerkala/content/prices.generated.ts.
// Себестоимость остаётся в консоли: репозиторий сайта публичный, в файл идут только цены.
import { config } from 'dotenv'
import { writeFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { loadMirrorPricingData, mirrorCost, type MirrorCostRequest } from '../lib/mirror/mirrorCost'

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

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('нет NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY в .env.local')
  const data = await loadMirrorPricingData(createClient(url, key, { auth: { persistSession: false } }))

  const out: Record<string, { from: number; engine: number; label: string }> = {}
  let financeSource = ''
  for (const c of CONFIGS) {
    const { quote, chain, mirrorSource } = mirrorCost(data, c.req)
    if (!quote.complete) {
      throw new Error(`${c.key}: расчёт неполный — ${quote.missing.map(m => `${m.label} (${m.reason})`).join('; ')}`)
    }
    if (!chain.retailTarget) throw new Error(`${c.key}: цепочка цены не посчиталась — ${chain.missing.join('; ')}`)
    const engine = chain.retailTarget.perPiece
    out[c.key] = { from: Math.ceil(engine / 100) * 100, engine, label: c.label }
    financeSource = `производство ${chain.production.perPiece} ₽ → ООО ${chain.oooPrice?.perPiece} ₽ → ИП ${chain.ipCost?.perPiece} ₽ → розница на марже ИП ${chain.retailTargetPct}%`
    console.log(`\n${c.key} — ${c.label} (${mirrorSource})`)
    console.log(`  зеркало ${quote.glassCost} ₽`)
    for (const l of [...quote.lines, ...quote.laborLines]) console.log(`  ${l.label}: ${l.qty} ${l.unit} × ${l.unitPrice} = ${l.total} ₽`)
    console.log(`  себестоимость ${quote.directCost} ₽ → цена ${engine} ₽ → «от» ${out[c.key].from} ₽ (${financeSource})`)
  }

  if (!process.argv.includes('--write')) return
  const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' })
  const body = Object.entries(out)
    .map(([k, v]) => `  ${k}: { from: ${v.from}, engine: ${v.engine}, label: ${JSON.stringify(v.label)} },`).join('\n')
  writeFileSync('sites/zerkala/content/prices.generated.ts',
`// Сгенерировано: npx tsx scripts/site-zerkala-prices.ts --write (из mglass-app). Руками не править.
// Цена = розница цепочки «Расчёта» (lib/mirror/mirrorCost → mirrorChain): закупка → прайс ООО →
// себестоимость ИП → розница на цели; ${financeSource}. Серебро 4 мм, без доставки и монтажа.
// engine — цена до рубля, from — она же, округлённая вверх до 100 ₽ для витрины.
export const PRICES_COMPUTED_AT = "${day}";

export const PRICES = {
${body}
} as const;

export type PriceKey = keyof typeof PRICES;
`)
  console.log(`\nзаписано sites/zerkala/content/prices.generated.ts (${day})`)
}

main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
