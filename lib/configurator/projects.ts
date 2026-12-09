import 'server-only'
import { randomBytes } from 'node:crypto'
import { createServiceClient } from '@/lib/supabase-service'
import { parseKpConfig, type KpConfig } from '@/lib/kp/configurator'
import { serverQuote } from '@/lib/configurator/serverQuote'
import { clientPriceFrom } from '@/lib/configurator/pricing'

// «Мой 3D-проект»: душевая, собранная на сайте, по ссылке без входа. Цены считает сервер
// тем же движком, что и конструктор (без доставки), — из браузера берётся только состав.
export type SavedProject = { token: string; config: KpConfig; priceProduct: number | null; priceTurnkey: number | null; createdAt: string }

export async function projectPrices(c: KpConfig): Promise<{ product: number | null; turnkey: number | null }> {
  const base = {
    model: c.model, dims: c.dims, thickness: 8, tier: c.tier ?? 'budget', glassType: c.glassType, finishId: c.finishId,
    choice: c.choice, qtyChoice: c.qtyChoice, variant: c.variant, hingesPerDoor: c.hingesPerDoor, withDelivery: false,
  }
  const [p, t] = await Promise.all([
    serverQuote({ ...base, withMeasure: false, withInstall: false }),
    serverQuote({ ...base, withMeasure: true, withInstall: true }),
  ])
  return {
    product: p.complete ? clientPriceFrom(p.clientTotal) : null,
    turnkey: t.complete ? clientPriceFrom(t.clientTotal) : null,
  }
}

export async function saveProject(raw: unknown, source: string | null): Promise<SavedProject | null> {
  const config = parseKpConfig(raw)
  if (!config) return null
  const { product, turnkey } = await projectPrices(config)
  const token = randomBytes(16).toString('hex')
  const { data, error } = await createServiceClient().from('configurator_projects')
    .insert({ token, config, price_product: product, price_turnkey: turnkey, source: source?.slice(0, 200) ?? null })
    .select('created_at').single()
  if (error || !data) { console.error('[configurator/project] insert:', error?.message); return null }
  return { token, config, priceProduct: product, priceTurnkey: turnkey, createdAt: String(data.created_at) }
}

export async function loadProject(token: string): Promise<SavedProject | null> {
  if (!/^[a-f0-9]{32}$/.test(token)) return null
  const svc = createServiceClient()
  const { data } = await svc.from('configurator_projects')
    .select('id, config, price_product, price_turnkey, created_at, opened_at').eq('token', token).maybeSingle()
  if (!data) return null
  const config = parseKpConfig(data.config)
  if (!config) return null
  if (!data.opened_at) {
    const { error } = await svc.from('configurator_projects').update({ opened_at: new Date().toISOString() }).eq('id', data.id).select('id')
    if (error) console.error('[configurator/project] opened_at:', error.message)
  }
  return { token, config, priceProduct: data.price_product, priceTurnkey: data.price_turnkey, createdAt: String(data.created_at) }
}
