// Серверный расчёт душевой по комплекту + цена сметчиком от ИП. Один код для
// визуализатора (/api/configurator/quote) и коннектора Claude (lib/mcp/tools.ts):
// цену считают формулы приложения, а не модель.
import { getModel } from '@/lib/configurator/arrangement'
import { computeKitQuantities, computeKitPrice, chosenHingeKgPer2, type RoleId, type KitOptions } from '@/lib/configurator/kit'
import type { Tier } from '@/lib/configurator/pricing'
import { createServiceClient } from '@/lib/supabase-service'
import { loadSmetaRates } from '@/lib/smeta'
import { smetaShowerQuote } from '@/lib/configurator/smetaQuote'
import { showerAdvice, type Advice } from '@/lib/configurator/advice'
import { resolveTierData } from '@/lib/configurator/priceVersion'
import { buildWithVariant, type QuoteRequest, type PriceProvenance } from '@/lib/configurator/quoteContract'

export async function computeShowerQuote(body: QuoteRequest) {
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

  // Цена — сметчиком от ИП (решение владельца 08.12.2026): материалы из комплекта, работы
  // и брак по ставкам сметчика, цена при цели и при минимуме маржи. Ставки — живые из
  // справочника smeta_rates, недостающие — заводские.
  const { rates: smetaRates } = await loadSmetaRates(createServiceClient(), 'ip')
  const smetaOpts = { orderItems: body.orderItems, withDelivery: body.withDelivery }
  const smeta = smetaShowerQuote(price, smetaRates, smetaOpts)

  // Подсказки: вес двери против паспорта петли и габаритные правила. Цена опции — разница смет.
  const kgPer2 = chosenHingeKgPer2(library, kit, opts)
  const hingeDoors = q.hingeDoors ?? []
  const hingeLine = price.lines.filter(l => l.role === 'hinge').reduce((s, l) => s + l.qty, 0)
  const hingesPerDoor = hingeDoors.length ? Math.round(hingeLine / hingeDoors.length) : 0
  const advice: (Advice & { delta?: number })[] = showerAdvice({
    doors: hingeDoors, thickness, kgPer2, hingesPerDoor, height: body.dims.height,
    fixedWidths: assembly.glass.filter(g => g.role !== 'door').map(g => Math.round(g.size[0] * 1000)),
    swingDoorWidths: hingeDoors.map(d => d.w),
  }).map(a => {
    if (!a.action) return a
    const alt = computeKitPrice(q, library, kit, rates, finance, { ...opts, hingesPerDoor: a.action.hingesPerDoor })
    const altSmeta = smetaShowerQuote(alt, smetaRates, smetaOpts)
    const delta = altSmeta.priceTarget != null && smeta.priceTarget != null ? altSmeta.priceTarget - smeta.priceTarget : undefined
    return { ...a, ...(delta != null ? { delta } : {}) }
  })
  const clientTotal = smeta.priceTarget ?? 0
  const complete = price.complete && smeta.priceTarget != null && smeta.missing.length === 0

  const provenance: PriceProvenance = version && validUntil
    ? { version: version.id, label: version.label, publishedAt: version.publishedAt, validUntil }
    : null
  const { estimate: _est, ...smetaOut } = smeta
  void _est
  return { price, smeta: smetaOut, advice, provenance, clientTotal, complete, assembly, model }
}
