// Ядро сметчика: одно определение себестоимости, цены и маржи для розницы (ИП) и опта (ООО).
// Методика — docs/smetchik/PLAN.md, решения владельца 07.12.2026.
//
// Модуль чистый: не читает базу и не знает про экраны. На входе строки себестоимости заказа
// и ставки юрлица, на выходе цена для цели, цена на минимуме, маржа при заданной цене и
// потолок скидки. Калькуляторы и API дают только состав заказа, деньги считает это ядро.
//
// Определения (одни для ИП и ООО):
//   P  — чек клиента с НДС;  E = P / (1 + НДС)  — выручка без НДС.
//   Себестоимость строки «как платим». Входной НДС вычитается только у строк, где он есть
//   (стекло, закалка, подрядные услуги ООО). У ИП вычета нет: всё, что куплено, — затрата.
//   Свои операции цеха на окладе (кромка) — видны, но в переменные не входят.
//   Налог с оборота у ИП — УСН с нового рубля, % от E. У ООО налог на прибыль не переменный.
//   Проценты от чека — менеджер, реализация, партнёр, эквайринг, отсрочка, прочие: доли P.
//   Вклад = E − себестоимость без входного НДС − налог с оборота − проценты от чека.
//   Маржа = вклад / E. Цена = себестоимость / (1 − сумма долей), не наценкой.

export type Entity = 'ip' | 'ooo'
export type Group = 'product' | 'install' | 'delivery'

export const GROUP_LABEL: Record<Group, string> = { product: 'Изделия', install: 'Монтаж', delivery: 'Доставка' }

export type CostLine = {
  key: string
  label: string
  group?: Group            // по умолчанию — изделия
  amount: number           // ₽ как платим (с НДС поставщика, если он есть)
  inputVat?: boolean       // поставщик выставляет НДС по ставке юрлица и его можно вычесть
  own?: boolean            // своя операция цеха на окладе: показать, но не считать переменной
  defectIncluded?: boolean // брак уже заложен (изделие у ООО по B2B-прайсу): второй раз не считаем
  how?: string
}

export type PercentKey = 'manager' | 'realization' | 'partner' | 'acquiring' | 'deferral' | 'other'
export const PERCENT_LABEL: Record<PercentKey, string> = {
  manager: 'Менеджер', realization: 'Отдел реализации', partner: 'Партнёр',
  acquiring: 'Эквайринг', deferral: 'Отсрочка платежа', other: 'Прочие',
}

export type EntityTax = {
  vatPct: number                 // НДС в чеке: ИП 5, ООО 22
  inputVatDeductible: boolean    // ООО — да, ИП — нет
  turnoverTaxPct: number         // налог с выручки без НДС: ИП УСН с нового рубля 3, ООО 0
}

export type MarginPolicy = {
  target: Record<Group, number>  // цель, % от выручки без НДС
  min: number                    // ниже — только с согласия владельца
  floor: number                  // абсолютный пол
}

export type EstimateInput = {
  entity: Entity
  tax: EntityTax
  lines: CostLine[]
  percents: Partial<Record<PercentKey, number>>   // % от чека с НДС
  margin: MarginPolicy
  defectPct?: number | null      // брак и переделки, % от переменных изделий (без монтажа и доставки)
  price?: number | null          // чек с НДС после скидки — посчитать маржу при этой цене
  listPrice?: number | null      // цена до скидки — для потолка скидки (по умолчанию = price)
}

export type GroupResult = {
  group: Group
  cost: number             // переменные как платим
  inputVat: number         // входной НДС к вычету
  costNet: number          // себестоимость без входного НДС
  targetPct: number
  priceForTarget: number | null   // чек с НДС
}

export type Light = 'green' | 'amber' | 'red' | 'below_floor'

export type AtPrice = {
  price: number
  revenueExVat: number
  vatOut: number
  inputVat: number
  vatToPay: number
  turnoverTax: number
  taxTotal: number                 // НДС к уплате + налог с оборота
  percents: { key: PercentKey; label: string; pct: number; amount: number }[]
  percentsTotal: number
  contribution: number             // остаётся с заказа
  marginPct: number                // % от выручки без НДС
  remainsPctOfCheck: number        // % от чека — так считали розничные фонды
  light: Light
  maxDiscountPct: number | null    // от listPrice, чтобы маржа не упала ниже min
}

export type Estimate = {
  entity: Entity
  lines: CostLine[]
  own: CostLine[]
  cost: number
  inputVat: number
  costNet: number
  ownTotal: number
  percentsPct: number              // сумма долей чека, %
  groups: GroupResult[]
  priceForTarget: number | null    // сумма цен групп, каждая по своей цели
  priceForMin: number | null       // весь заказ на минимальной марже
  priceForFloor: number | null
  atPrice: AtPrice | null
  missing: string[]
}

const r = Math.round
const r1 = (x: number) => Math.round(x * 10) / 10
const vatPart = (sum: number, rate: number) => sum * rate / (100 + rate)

// Цена с НДС, при которой маржа на costNet равна m (% от выручки без НДС).
//   E·(1 − m − t) − p·P = costNet,  P = E·(1 + v)  ⇒  E = costNet / (1 − m − t − p·(1 + v))
export function priceAtMargin(costNet: number, marginPct: number, tax: EntityTax, percentsPct: number): number | null {
  const v = tax.vatPct / 100
  const keep = 1 - marginPct / 100 - tax.turnoverTaxPct / 100 - percentsPct / 100 * (1 + v)
  if (!(costNet > 0) || !(keep > 0)) return null
  return r(costNet / keep * (1 + v))
}

export function estimate(input: EstimateInput): Estimate {
  const { tax, margin } = input
  const missing: string[] = []
  const base = input.lines.filter(l => !l.own && l.amount > 0)
  // Брак и переделки — доля переменных изделий, без входного НДС: переделка — это повтор закупки,
  // но вычет по ней не гарантирован, считаем осторожно.
  const productCost = base.filter(l => (l.group ?? 'product') === 'product' && !l.defectIncluded).reduce((s, l) => s + l.amount, 0)
  const defect = Number(input.defectPct) > 0 ? r(productCost * Number(input.defectPct) / 100) : 0
  const variable = defect > 0
    ? [...base, { key: 'defect', label: 'Брак и переделки', amount: defect, how: `${input.defectPct}% от переменных изделий` }]
    : base
  const own = input.lines.filter(l => l.own && l.amount > 0)

  const vatInOf = (l: CostLine) => tax.inputVatDeductible && l.inputVat ? vatPart(l.amount, tax.vatPct) : 0

  const percentsPct = (Object.keys(PERCENT_LABEL) as PercentKey[])
    .reduce((s, k) => s + (Number(input.percents[k]) || 0), 0)
  if (input.percents.manager == null) missing.push('ставка менеджера')

  const groups: GroupResult[] = (Object.keys(GROUP_LABEL) as Group[]).map(group => {
    const ls = variable.filter(l => (l.group ?? 'product') === group)
    const cost = ls.reduce((s, l) => s + l.amount, 0)
    const inputVat = ls.reduce((s, l) => s + vatInOf(l), 0)
    const targetPct = margin.target[group]
    return { group, cost: r(cost), inputVat: r(inputVat), costNet: r(cost - inputVat), targetPct,
      priceForTarget: cost > 0 ? priceAtMargin(cost - inputVat, targetPct, tax, percentsPct) : null }
  }).filter(g => g.cost > 0)

  const cost = variable.reduce((s, l) => s + l.amount, 0)
  const inputVat = variable.reduce((s, l) => s + vatInOf(l), 0)
  const costNet = cost - inputVat

  const priceForTarget = groups.length && groups.every(g => g.priceForTarget != null)
    ? groups.reduce((s, g) => s + (g.priceForTarget as number), 0) : null

  let atPrice: AtPrice | null = null
  const P = Number(input.price)
  if (input.price != null && P > 0) {
    const E = P * 100 / (100 + tax.vatPct)
    const vatOut = P - E
    const turnoverTax = E * tax.turnoverTaxPct / 100
    const percents = (Object.keys(PERCENT_LABEL) as PercentKey[])
      .filter(k => Number(input.percents[k]) > 0)
      .map(k => ({ key: k, label: PERCENT_LABEL[k], pct: Number(input.percents[k]), amount: r(P * Number(input.percents[k]) / 100) }))
    const percentsTotal = percents.reduce((s, p) => s + p.amount, 0)
    // Считаем от округлённых статей: «чек − переменные − налоги − проценты = остаток» сходится до рубля.
    const vatToPay = r(vatOut) - r(inputVat)
    const contribution = r(P) - r(cost) - vatToPay - r(turnoverTax) - percentsTotal
    const marginPct = r1(contribution / E * 100)
    const priceMin = priceAtMargin(costNet, margin.min, tax, percentsPct)
    const list = Number(input.listPrice) > 0 ? Number(input.listPrice) : P
    atPrice = {
      price: r(P), revenueExVat: r(E), vatOut: r(vatOut), inputVat: r(inputVat), vatToPay,
      turnoverTax: r(turnoverTax), taxTotal: vatToPay + r(turnoverTax),
      percents, percentsTotal, contribution, marginPct,
      remainsPctOfCheck: r1(contribution / P * 100),
      light: marginPct >= margin.target.product ? 'green' : marginPct >= margin.min ? 'amber'
        : marginPct >= margin.floor ? 'red' : 'below_floor',
      maxDiscountPct: priceMin == null ? null : Math.max(0, r1((1 - priceMin / list) * 100)),
    }
  }

  return {
    entity: input.entity,
    lines: variable, own,
    cost: r(cost), inputVat: r(inputVat), costNet: r(costNet),
    ownTotal: r(own.reduce((s, l) => s + l.amount, 0)),
    percentsPct: r1(percentsPct),
    groups,
    priceForTarget,
    priceForMin: priceAtMargin(costNet, margin.min, tax, percentsPct),
    priceForFloor: priceAtMargin(costNet, margin.floor, tax, percentsPct),
    atPrice,
    missing,
  }
}
