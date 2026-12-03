import { readFileSync } from 'fs'
import { createClient } from '@supabase/supabase-js'

const env = Object.fromEntries(readFileSync('.env.local', 'utf8').split('\n')
  .map(l => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean)
  .map(m => [m![1], m![2].replace(/^["']|["']$/g, '')]))
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const dashes = (s: string) => s.replace(/[‐‑‒–—−]/g, '-')
const oldIn = (no: string, p: string | null) =>
  !no || no === '—' || !p ? false : new RegExp(`(^|\\D)${escRe(dashes(no))}(\\D|$)`).test(dashes(p))
const newIn = (no: string, p: string | null) => {
  if (!no || no === '—' || !p) return false
  const pat = escRe(dashes(no)).replace(/\d+/g, d => { const z = (d.match(/^0+(?=\d)/) ?? [''])[0].length; return z ? `0{${z},}${d.slice(z)}` : d })
  return new RegExp(`(^|\\D)${pat}(\\D|$)`).test(dashes(p))
}

async function main() {
  const { data: rows } = await sb.from('bank_statement_rows').select('id, amount, purpose, inn, op_date').eq('direction', 'in').limit(2000)
  const { data: invs } = await sb.from('invoices').select('id, invoice_no, amount').neq('status', 'cancelled').limit(5000)
  let add = 0, lost = 0
  const ex: string[] = []
  for (const r of rows ?? []) for (const i of invs ?? []) {
    const o = oldIn(String(i.invoice_no ?? ''), r.purpose), n = newIn(String(i.invoice_no ?? ''), r.purpose)
    if (n && !o) { add++; if (ex.length < 14) ex.push(`${r.op_date} ${Number(r.amount).toFixed(0)}₽ → счёт ${i.invoice_no} (${Number(i.amount).toFixed(0)}₽) | ${String(r.purpose).slice(0, 72)}`) }
    if (o && !n) lost++
  }
  console.log(`строк ${rows?.length}, счетов ${invs?.length}`)
  console.log(`новых совпадений ${add}, потерянных ${lost}`)
  ex.forEach(e => console.log(' ·', e))

}
main().catch(e => { console.log('СБОЙ:', e.message); process.exit(1) })
