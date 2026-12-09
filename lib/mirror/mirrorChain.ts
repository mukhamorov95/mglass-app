import { estimate, type CostLine, type Estimate, type SmetaRates } from '@/lib/smeta'

// Цепочка цены зеркала (владелец 09.12.2026): три колонки вместо одной «себестоимость ÷ 0,52».
//   1. Производство, ООО: только переменные закупки (стекло, подсветка, рама, подложка, упаковка)
//      плюс брак. Сборщик, резка, сварка, кромка — цех на окладе, в заказ не входят.
//   2. Цена ООО (B2B-прайс): производство на цели маржи ООО с НДС 22% и менеджером B2B.
//   3. Себестоимость ИП M-Glass: цена ООО минус скидка M GLASS (20% в b2b_clients).
//   4. Розница: себестоимость ИП на цели маржи ИП — налог 7,62%, менеджер, реализация,
//      партнёр, прочие вычитаются явно (ставки — справочник сметчика smeta_rates).
// Маржа группы — сколько остаётся у ООО и ИП вместе с одного розничного чека: эту цифру
// владелец и называл «около 50%».

export type ChainInput = {
  lines: CostLine[]          // производство на все штуки, ₽ как платим
  quantity: number
  ooo: SmetaRates
  ip: SmetaRates
  mgDiscountPct: number      // скидка M GLASS у ООО, %
  retailTargetPct?: number   // цель ИП; по умолчанию — из справочника сметчика
  partnerKnown?: boolean     // известный партнёр (10%) вместо резерва (3%)
  price?: number | null      // розничный чек за все штуки — посчитать маржу при нём
}

export type ChainColumn = { total: number; perPiece: number }
const col = (total: number, n: number): ChainColumn => ({ total: Math.round(total), perPiece: Math.round(total / n) })

export type MirrorChain = {
  production: ChainColumn          // себестоимость производства, ООО
  oooPrice: ChainColumn | null     // B2B-прайс ООО (с НДС)
  ipCost: ChainColumn | null       // себестоимость ИП = прайс ООО − скидка M GLASS
  retailTarget: ChainColumn | null // розница на цели ИП
  retailMin: ChainColumn | null    // розница на минимуме ИП
  retailTargetPct: number
  retailMinPct: number
  oooTargetPct: number
  mgDiscountPct: number
  // При розничном чеке (переданном или на цели): что остаётся каждому и группе.
  at: {
    price: number
    oooContribution: number
    ipContribution: number
    groupContribution: number
    groupMarginPct: number         // % розничной выручки без НДС
    ipMarginPct: number
  } | null
  ooo: Estimate
  ip: Estimate | null
  missing: string[]
}

export function mirrorChain(input: ChainInput): MirrorChain {
  const n = Math.max(1, Math.floor(input.quantity))
  const { ooo: oooR, ip: ipR } = input
  const missing: string[] = []

  const ooo = estimate({
    entity: 'ooo', tax: oooR.tax, lines: input.lines,
    percents: oooR.percents, margin: oooR.margin, defectPct: oooR.defectPct,
  })
  missing.push(...ooo.missing)
  const production = ooo.cost
  const oooPrice = ooo.priceForTarget
  const retailTargetPct = input.retailTargetPct ?? ipR.margin.target.product
  const retailMinPct = Math.min(ipR.margin.min, retailTargetPct)

  if (oooPrice == null) {
    missing.push('цена ООО не считается: нет себестоимости производства')
    return {
      production: col(production, n), oooPrice: null, ipCost: null, retailTarget: null, retailMin: null,
      retailTargetPct, retailMinPct, oooTargetPct: oooR.margin.target.product, mgDiscountPct: input.mgDiscountPct,
      at: null, ooo, ip: null, missing,
    }
  }

  // ИП покупает у ООО по прайсу со скидкой; НДС 22% в этой цене ИП не вычитает — затрата целиком.
  const ipCost = Math.round(oooPrice * (1 - input.mgDiscountPct / 100))
  const partner = input.partnerKnown ? ipR.partnerKnownPct ?? ipR.percents.partner : ipR.percents.partner
  const ipPercents = { ...ipR.percents, partner }
  const ipLines: CostLine[] = [{ key: 'ooo', label: `Изделие у ООО (B2B −${input.mgDiscountPct}%)`, amount: ipCost }]
  // Брак уже заложен в производстве ООО — у ИП его второй раз не считаем.
  const ipMargin = { ...ipR.margin, target: { ...ipR.margin.target, product: retailTargetPct }, min: retailMinPct }
  const retailTarget = estimate({ entity: 'ip', tax: ipR.tax, lines: ipLines, percents: ipPercents, margin: ipMargin, defectPct: 0 }).priceForTarget
  const P = Number(input.price) > 0 ? Number(input.price) : retailTarget
  const ip = estimate({ entity: 'ip', tax: ipR.tax, lines: ipLines, percents: ipPercents, margin: ipMargin, defectPct: 0, price: P })
  missing.push(...ip.missing)

  // Что остаётся ООО на внутренней продаже ИП (по цене со скидкой).
  const oooAt = estimate({
    entity: 'ooo', tax: oooR.tax, lines: input.lines,
    percents: oooR.percents, margin: oooR.margin, defectPct: oooR.defectPct, price: ipCost,
  }).atPrice
  const ipAt = ip.atPrice
  const at = oooAt && ipAt ? {
    price: ipAt.price,
    oooContribution: oooAt.contribution,
    ipContribution: ipAt.contribution,
    groupContribution: oooAt.contribution + ipAt.contribution,
    groupMarginPct: Math.round((oooAt.contribution + ipAt.contribution) / ipAt.revenueExVat * 1000) / 10,
    ipMarginPct: ipAt.marginPct,
  } : null

  return {
    production: col(production, n),
    oooPrice: col(oooPrice, n),
    ipCost: col(ipCost, n),
    retailTarget: retailTarget != null ? col(retailTarget, n) : null,
    retailMin: ip.priceForMin != null ? col(ip.priceForMin, n) : null,
    retailTargetPct, retailMinPct,
    oooTargetPct: oooR.margin.target.product,
    mgDiscountPct: input.mgDiscountPct,
    at, ooo, ip, missing,
  }
}
