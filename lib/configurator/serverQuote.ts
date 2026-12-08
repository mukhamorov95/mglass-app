import 'server-only'
import { getModel } from '@/lib/configurator/arrangement'
import { computeKitQuantities, computeKitPrice, chosenHingeKgPer2, type RoleId, type KitOptions, type KitPriceResult } from '@/lib/configurator/kit'
import type { Tier } from '@/lib/configurator/pricing'
import { resolveTierData } from '@/lib/configurator/priceVersion'
import { buildWithVariant, type QuoteRequest, type QuoteAdvice, type PriceProvenance } from '@/lib/configurator/quoteContract'
import { createServiceClient } from '@/lib/supabase-service'
import { loadSmetaRates } from '@/lib/smeta'
import { smetaShowerQuote, type SmetaQuote } from '@/lib/configurator/smetaQuote'
import { showerAdvice } from '@/lib/configurator/advice'

// Цена конфигуратора на сервере: комплект модели → материалы, сметчик от ИП → цена при
// цели и минимуме маржи, подсказки с ценой опции. Один расчёт для /api/configurator/quote
// и для варианта, который клиент сохраняет из КП по ссылке (цена считается здесь,
// а не берётся из браузера).

export type ServerQuote = {
  price: KitPriceResult
  smeta: SmetaQuote
  advice: QuoteAdvice[]
  clientTotal: number
  complete: boolean
  provenance: PriceProvenance
}

export async function serverQuote(body: QuoteRequest): Promise<ServerQuote> {
  const tier: Tier = body.tier === 'premium' ? 'premium' : 'budget'
  const thickness = body.thickness ?? 8
  const model = getModel(body.model)
  const { data: { library, rates, kits }, finance, version, validUntil } = await resolveTierData(tier, body.version)
  const assembly = buildWithVariant(model, body.dims, thickness, body.variant)
  const q = computeKitQuantities(assembly, thickness, model, rates.capMargin)
  const kit = kits[body.model] ?? { slots: [] }
  const opts: KitOptions = {
    glassType: body.glassType, finishId: body.finishId, withDelivery: body.withDelivery, floors: body.floors,
    choice: body.choice as Partial<Record<RoleId, string>> | undefined,
    qtyChoice: body.qtyChoice as Partial<Record<RoleId, number>> | undefined,
    zoneId: body.zoneId, km: body.km, installFactors: body.installFactors,
    hingesPerDoor: body.hingesPerDoor,
  }
  const price = computeKitPrice(q, library, kit, rates, finance, opts)

  // Ставки сметчика — живые из smeta_rates, недостающие — заводские.
  const { rates: smetaRates } = await loadSmetaRates(createServiceClient(), 'ip')
  const smetaOpts = { orderItems: body.orderItems, withDelivery: body.withDelivery, withMeasure: body.withMeasure, withInstall: body.withInstall }
  const { estimate: _est, ...smeta } = smetaShowerQuote(price, smetaRates, smetaOpts)
  void _est

  // Подсказки: вес двери против паспорта петли и габаритные правила. Цена опции — разница смет.
  const kgPer2 = chosenHingeKgPer2(library, kit, opts)
  const hingeDoors = q.hingeDoors ?? []
  const hingeLine = price.lines.filter(l => l.role === 'hinge').reduce((s, l) => s + l.qty, 0)
  const hingesPerDoor = hingeDoors.length ? Math.round(hingeLine / hingeDoors.length) : 0
  const advice: QuoteAdvice[] = showerAdvice({
    doors: hingeDoors, thickness, kgPer2, hingesPerDoor, height: body.dims.height,
    fixedWidths: assembly.glass.filter(g => g.role !== 'door').map(g => Math.round(g.size[0] * 1000)),
    swingDoorWidths: hingeDoors.map(d => d.w),
  }).map(a => {
    if (!a.action) return a
    const alt = computeKitPrice(q, library, kit, rates, finance, { ...opts, hingesPerDoor: a.action.hingesPerDoor })
    const altPrice = smetaShowerQuote(alt, smetaRates, smetaOpts).priceTarget
    return altPrice != null && smeta.priceTarget != null ? { ...a, delta: altPrice - smeta.priceTarget } : a
  })

  const provenance: PriceProvenance = version && validUntil
    ? { version: version.id, label: version.label, publishedAt: version.publishedAt, validUntil }
    : null
  return {
    price, smeta, advice, provenance,
    clientTotal: smeta.priceTarget ?? 0,
    complete: price.complete && smeta.priceTarget != null && smeta.missing.length === 0,
  }
}
