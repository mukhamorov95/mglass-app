// Защита от продажи в минус (решение владельца 09.12.2026, P0 аудита сметчика).
//
// Маржа здесь — по ядру сметчика (lib/smeta/estimate): выручка без НДС минус переменные
// (материал, закалка, подрядчики, доставка на закалку, упаковка, брак), минус входной НДС
// только там, где он есть, минус проценты от чека. Своя работа цеха на окладе не входит.
//
// Уровни — ставки юрлица (smeta_rates): цель 40, минимум 30, пол 25.
//   ≥ минимума            — можно
//   пол … минимум         — можно, отметка РОПа (согласование цены)
//   0 … пол               — только владелец
//   < 0 (ниже переменных) — счёт и цена не выпускаются, исключение — владелец
import { b2bCostLines } from './b2b'
import { estimate, type MarginPolicy } from './estimate'
import { OOO_RATES, type SmetaRates } from './rates'

export type GateLevel = 'ok' | 'rop' | 'owner' | 'below_cost'

export function marginGate(marginPct: number, m: Pick<MarginPolicy, 'min' | 'floor'>): GateLevel {
  if (!Number.isFinite(marginPct)) return 'owner'
  if (marginPct < 0) return 'below_cost'
  if (marginPct < m.floor) return 'owner'
  if (marginPct < m.min) return 'rop'
  return 'ok'
}

export type OrderMargin = { marginPct: number; contribution: number; cost: number; level: GateLevel }

// Маржа B2B-заказа (ООО) по сохранённым позициям калькулятора при цене price (с НДС).
// null — у позиций нет себестоимости: судить не по чему, решает человек.
export function b2bOrderMargin(items: unknown, price: number, rates: SmetaRates = OOO_RATES): OrderMargin | null {
  const list = Array.isArray(items) ? (items as Record<string, unknown>[]) : []
  const lines = b2bCostLines(list)
  if (!lines.some(l => !l.own) || !(price > 0)) return null
  const est = estimate({
    entity: 'ooo', tax: rates.tax, lines, percents: rates.percents, margin: rates.margin,
    defectPct: rates.defectPct, price,
  })
  const at = est.atPrice!
  return { marginPct: at.marginPct, contribution: at.contribution, cost: est.cost, level: marginGate(at.marginPct, rates.margin) }
}

export function gateMessage(ref: string, g: OrderMargin): string {
  const m = `${g.marginPct.toLocaleString('ru-RU')}%`
  switch (g.level) {
    case 'below_cost':
      return `${ref}: цена ниже переменной себестоимости (маржа ${m}, с заказа остаётся ${g.contribution.toLocaleString('ru-RU')} ₽). Так продавать нельзя — только решение владельца.`
    case 'owner':
      return `${ref}: маржа ${m} ниже пола — нужна отметка владельца в «Согласовать цену».`
    case 'rop':
      return `${ref}: маржа ${m} ниже минимума — нужна отметка в «Согласовать цену».`
    default:
      return ''
  }
}
