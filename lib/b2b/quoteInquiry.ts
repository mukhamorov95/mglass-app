import type { SupabaseClient } from '@supabase/supabase-js'
import { applyClientPrices, loadClientPrices } from './clientPrices'
import { loadB2BMaterials } from './loadMaterials'
import { parseSpec } from './parseSpec'
import { quote, type QuoterDeps } from './quoter'
import { loadB2BRates } from './rates'

export async function quoteInquiry(sb: SupabaseClient, inquiry: { id: number; request: string | null; b2b_client_id: number | null }, selections: Record<number, number> = {}, onItem?: QuoterDeps['onItem']) {
  const clientId = inquiry.b2b_client_id
  const [catalog, rates, prices, buyer] = await Promise.all([
    loadB2BMaterials(sb, true), loadB2BRates(sb), loadClientPrices(sb, clientId),
    clientId == null ? null : sb.from('b2b_clients').select('discount_percent').eq('id', clientId).single(),
  ])
  if (buyer?.error || (clientId != null && buyer?.data?.discount_percent == null)) throw new Error('Не удалось получить скидку покупателя')
  const discountPercent = Number(buyer?.data?.discount_percent ?? 0)
  if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) throw new Error('Проверьте скидку покупателя')
  const { spec, doubts, nothingToParse } = parseSpec(inquiry.request ?? '', inquiry.id)
  const materials = applyClientPrices(catalog.materials, prices)
  const result = doubts.length
    ? { kind: 'incomplete' as const, gaps: [], questions: doubts }
    : quote(spec, { materials, rates: rates.rates, discountPercent, onItem }, selections)
  return { spec, doubts, nothingToParse, clientId, discountPercent, result }
}
