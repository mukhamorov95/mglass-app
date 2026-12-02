import type { B2BMaterial, B2BService } from './types'
import { DEFAULT_B2B_RATES, type B2BRates, type MinPriceReason } from './b2b/rates'
import { sheetAreaM2, wholeSheetsFor } from './b2b/wholeSheet'
import type { ManualPriceReason } from './b2b/manualReason'

export const VAT = 22  // ставка НДС, %

export type FacetPrice = {
  id?: number
  type_mm: number        // 10, 15 или 20
  cost_price: number     // себестоимость подрядчика ₽/м.п.
  transport_cost: number // транспортные расходы ₽/м.п.
  sale_price: number     // продажная цена клиенту ₽/м.п.
  active?: boolean
}

// Закалка, кромка, транспорт на закалку, упаковка и минимальные цены позиции —
// справочник b2b_rates (lib/b2b/rates.ts). calcItem без ставок берёт заводские.
export type { B2BRates, MinPriceReason } from './b2b/rates'

export const WASTE_OPTIONS = [
  { value: 10, label: '10% — проходной' },
  { value: 15, label: '15% — стандарт' },
  { value: 18, label: '18% — зеркало' },
  { value: 20, label: '20% — тонированное' },
  { value: 22, label: '22% — сатин' },
  { value: 25, label: '25% — декоративное' },
  { value: 30, label: '30% — рифлёное' },
  { value: 35, label: '35% — рифлёное с узором' },
  { value: 40, label: '40% — рифлёное MORU' },
  { value: 45, label: '45% — рифлёное Ультра' },
  { value: 50, label: '50% — специальный' },
]

function isTintedOrSpecialMaterial(category: string): boolean {
  return ['тонированное', 'сатин', 'рифленое', 'декоративное'].includes(category)
}

export function resolveMinLinePrice(
  category: string,
  width: number,
  height: number,
  hasTempering: boolean,
  minLine: B2BRates['minLine'] = DEFAULT_B2B_RATES.minLine,
): { minPricePerPiece: number; reason: MinPriceReason } | null {
  if (Math.min(width, height) < 250) {
    return { minPricePerPiece: minLine.narrow_detail, reason: 'narrow_detail' }
  }
  if (hasTempering && isTintedOrSpecialMaterial(category)) {
    return { minPricePerPiece: minLine.tinted_tempering, reason: 'tinted_tempering' }
  }
  if (hasTempering) {
    return { minPricePerPiece: minLine.glass_tempering, reason: 'glass_tempering' }
  }
  if (category === 'зеркало') {
    return { minPricePerPiece: minLine.mirror_no_tempering, reason: 'mirror_no_tempering' }
  }
  return null
}

export type ItemService = {
  id: number
  name: string
  type: 'percent' | 'per_m2' | 'fixed' | 'calculated' | 'film'
  value: number
  cost: number
  costPrice: number
}

export type B2BOrderItem = {
  localId: string
  comment?: string
  // Состав себестоимости изделия производства (зеркало с подсветкой, лофт): лента,
  // блок питания, кнопка, подложка, сборка. Раньше состав жил только в момент
  // расчёта и в позицию не сохранялся — в экономике заказа изделие выглядело как
  // «Материал 33 782 ₽» без комплектующих (замечание владельца 16.09.2026).
  bom?: { name: string; qty: number; unit: string; price?: number; total: number }[]
  materialId: number
  materialName: string
  category: string
  thickness: number
  width: number
  height: number
  quantity: number
  wastePercent: number
  hasTempering: boolean
  hasFacet: boolean
  facetTypeMm: number | null
  hasHoles?: boolean        // нужна сверловка — влияет на маршрут производства (lib/productionRouting.ts)
  hasSandblast?: boolean    // нужна песочка — отдельный этап маршрута (lib/productionRouting.ts)
  holes?: { d: number; n: number }[]  // группы отверстий «N штук диаметром D» — см. lib/production/holes.ts
  hasCutouts?: boolean      // есть вырезы — та же станция, что сверловка
  cutouts?: number          // сколько вырезов
  cutoutGroups?: { kind: 'outer' | 'inner'; cat: 1 | 2 | 3; n: number }[]  // вид и категория — lib/b2b/cutouts.ts
  shape?: 'rect' | 'curved' // криволинейный рез — станция curved
  hasTriplex?: boolean      // триплекс/склейка — станция triplex; стекло считается по каждому слою
  triplexLayers?: number    // 2 или 3 стекла в пакете (по умолчанию 2)
  // Доп. слои пакета (слой 1 = основной материал позиции). Толщины могут отличаться (напр. 4+6).
  triplexGlasses?: { materialId: number; materialName: string; thickness: number }[]
  costTriplex?: number      // себестоимость триплексации (за м² изделия, ×1)
  saleTriplex?: number      // продажа триплексации (за м² изделия, ×1)
  services: ItemService[]
  // площадь
  areaPiece: number
  totalAreaNet: number
  totalAreaBilled: number
  wholeSheets?: number      // позиция берёт листы целиком — деталь занимает лист (lib/b2b/wholeSheet)
  perimeterM: number
  // вес
  weightPerM2: number
  totalWeight: number
  // себестоимость (все с НДС, т.к. покупаем с НДС)
  costMaterial: number
  costTempering: number
  costFacet: number
  costEdge: number
  costTransport: number
  costPackaging: number
  saleFacet: number
  costWithVat: number
  inputVat: number
  costExVat: number
  // продажа (цена из прайса — финальная цена клиента вкл. НДС)
  pricePerM2: number      // цена из прайса ₽/м²
  margin: number          // расчётная наценка %
  vatRate: number
  servicesCost: number    // доп. услуги (итого)
  baseSaleExVat: number   // продажа без услуг и без НДС
  saleExVat: number       // продажа с услугами, без НДС
  outputVat: number
  saleIncVat: number      // итого к оплате клиентом
  // минимальная стоимость строки (когда деталь слишком мала)
  applyMinPrice?:     boolean   // false → мин. цена отключена для этой позиции (галочка снята)
  minPriceApplied?:   boolean
  minPriceReason?:    MinPriceReason
  originalLinePrice?: number
  minLinePrice?:      number
  minPriceDelta?:     number
  // Договорная цена позиции: менеджер вписал «Итого» руками (вкл. НДС, ПОСЛЕ
  // скидки — конечная сумма клиенту). null/undefined = считаем по прайсу.
  manualTotal?: number | null
  // true — цена раскидана автоматически из ручной корректировки ИТОГА просчёта
  // (lib/b2b/priceOverride.ts). Такую цену система вправе пересчитать сама;
  // manualTotal без этого флага — договорная цена, выставленная руками.
  manualAuto?: boolean
  // Д3 (docs/intake/INTAKE_ROUTE.md): причина договорной цены из закрытого списка
  // (lib/b2b/manualReason.ts). Без неё правка поверх прайса — немая дыра: торг не
  // отличить от ошибки справочника, и справочник не починить. У manualAuto не нужна.
  manualReason?: ManualPriceReason | null
  // А12: цена позиции пришла из индивидуального прайса клиента. Скидка клиента к
  // ней не применяется — это уже конечная договорённость, иначе скидка задвоится.
  clientPriced?: boolean
}

// Фактическое «Итого» позиции: ручная договорная цена, иначе прайс со скидкой.
// Единственная точка правды — все экраны и сохранение считают через неё.
export function effectiveItemTotal(item: B2BOrderItem, discountPercent: number): number {
  if (item.manualTotal != null) return item.manualTotal
  const pct = item.clientPriced ? 0 : discountPercent
  return Math.round(item.saleIncVat * (1 - pct / 100))
}

// Маржа ПОЗИЦИИ: договорная цена участвует как конечная сумма.
export function itemMarginPct(item: B2BOrderItem, discountPercent: number): number {
  const exVat = effectiveItemTotal(item, discountPercent) * 100 / (100 + VAT)
  return exVat > 0 ? Math.round((1 - item.costExVat / exVat) * 100) : 0
}

// Маржа ЗАКАЗА — одна на всю систему: взвешенная по выручке, а не среднее по позициям.
// Среднее врало: мелкая дорогая позиция маскировала крупную дешёвую, а скидка вообще не
// участвовала. Эта же формула уходит в margin_percent при сохранении, поэтому экран
// калькулятора, карточка сделки, бейдж «маржа < 15%» и отчёты показывают одно число.
export function orderMarginPct(items: B2BOrderItem[], discountPercent: number): number {
  const revExVat  = items.reduce((s, i) => s + effectiveItemTotal(i, discountPercent) * 100 / (100 + VAT), 0)
  const costExVat = items.reduce((s, i) => s + i.costExVat, 0)
  return revExVat > 0 ? Math.round((1 - costExVat / revExVat) * 100) : 0
}

export type B2BOrderTotals = {
  totalAreaNet: number
  totalWeight: number
  totalCostExVat: number
  totalInputVat: number
  totalCostWithVat: number
  totalSaleExVat: number
  totalOutputVat: number
  totalSaleIncVat: number
  totalAfterDiscount: number
  vatToState: number
  profit: number
  totalSaleExVatAfterDiscount: number
}

export function calcItem(
  mat: B2BMaterial,
  width: number,
  height: number,
  quantity: number,
  wastePercent: number,
  hasTempering: boolean = false,
  selectedServices: B2BService[] = [],
  hasFacet: boolean = false,
  facetTypeMm: number | null = null,
  facetPrices: FacetPrice[] = [],
  hasTriplex: boolean = false,
  triplexLayers: number = 2,
  triplexPrice: { salePerM2: number; costPerM2: number } | null = null,
  triplexExtraGlasses: B2BMaterial[] = [],   // слои 2..N; пусто → те же стёкла, что основной
  applyMinPrice: boolean = true,             // false → мин. цену не применяем (чистый расчёт по м²)
  rates: B2BRates = DEFAULT_B2B_RATES,       // из справочника b2b_rates; вызывающий загружает loadB2BRates
): Omit<B2BOrderItem, 'localId'> {
  const areaPiece       = r4(width * height / 1_000_000)
  const totalAreaNet    = r4(areaPiece * quantity)
  // Крупная деталь — целым листом (lib/b2b/wholeSheet); триплекс и проходной материал — по-старому
  const wholeSheets = hasTriplex || mat.passthrough ? null : wholeSheetsFor(width, height, quantity, mat)
  const totalAreaBilled = wholeSheets != null
    ? r4(wholeSheets * sheetAreaM2(mat))
    : r4(totalAreaNet * (1 + wastePercent / 100))
  const perimeterM      = r3(2 * (width + height) / 1000)

  // Триплекс: пакет из N стёкол (обычно 2), толщины могут отличаться (напр. 4+6).
  // Каждый слой считается по своей цене/толщине: материал, закалка, кромка, вес.
  // Триплексация (склейка) — за м² ИЗДЕЛИЯ (×1), из справочника услуг.
  const layers = hasTriplex ? (triplexLayers === 3 ? 3 : 2) : 1
  const extraGlasses: B2BMaterial[] = hasTriplex
    ? Array.from({ length: layers - 1 }, (_, i) => triplexExtraGlasses[i] ?? mat)
    : []
  const allGlasses = [mat, ...extraGlasses]

  const thicknessSum  = allGlasses.reduce((s, g) => s + g.thickness, 0)
  const costPerM2Sum  = allGlasses.reduce((s, g) => s + g.cost_price, 0)
  const salePerM2Sum  = allGlasses.reduce((s, g) => s + (g.sale_price ?? 0), 0)
  const temperPerM2   = allGlasses.reduce((s, g) => s + (rates.temperingPerM2[g.thickness] ?? 0), 0)

  const weightPerM2 = thicknessSum * 2.5
  const totalWeight = r2(totalAreaNet * weightPerM2)

  // Себестоимость — все цены С НДС 22%
  const costMaterial  = Math.round(totalAreaBilled * costPerM2Sum)
  const costTempering = hasTempering
    ? Math.round(totalAreaNet * temperPerM2)
    : 0
  const costEdge      = Math.round(perimeterM * quantity * rates.edgePerM * layers)
  // Доставка на закалку — только если деталь реально едет в печь; без закалки нет и рейса.
  const costTransport = hasTempering ? Math.round(quantity * rates.transportPerPiece) : 0
  const costPackaging = Math.round(totalAreaNet * rates.packagingPerM2)
  const costTriplex   = hasTriplex ? Math.round(totalAreaNet * (triplexPrice?.costPerM2 ?? 0)) : 0
  const saleTriplex   = hasTriplex ? Math.round(totalAreaNet * (triplexPrice?.salePerM2 ?? 0)) : 0

  const facetPrice = hasFacet && facetTypeMm
    ? facetPrices.find(f => f.type_mm === facetTypeMm)
    : undefined
  const costFacet = facetPrice
    ? Math.round(perimeterM * quantity * (facetPrice.cost_price + facetPrice.transport_cost))
    : 0
  const saleFacet = facetPrice
    ? Math.round(perimeterM * quantity * facetPrice.sale_price)
    : 0

  const costWithVatBase = costMaterial + costTempering + costFacet + costEdge + costTransport + costPackaging + costTriplex

  // Продажа — цена из прайса (финальная цена клиента, вкл. НДС); сумма по слоям пакета
  const pricePerM2     = salePerM2Sum   // ₽/м² по прайсу; для триплекса — сумма слоёв пакета
  const baseSaleIncVat = Math.round(salePerM2Sum * totalAreaNet)
  const baseSaleExVat  = Math.round(baseSaleIncVat * 100 / (100 + VAT))

  // Доп. услуги: цена продажи + закупочная себестоимость
  const services: ItemService[] = selectedServices.map(s => {
    let cost = 0
    if (s.type === 'percent') cost = Math.round(baseSaleIncVat * s.value / 100)
    else if (s.type === 'per_m2') cost = Math.round(totalAreaNet * s.value)
    else if (s.type === 'fixed') cost = Math.round(s.value * quantity)

    // Закупочная себестоимость услуги
    let costPrice = 0
    if (s.type === 'per_m2') costPrice = Math.round(totalAreaNet * (s.cost_price ?? 0))
    else if (s.type === 'fixed') costPrice = Math.round((s.cost_price ?? 0) * quantity)
    // percent: себестоимость не задаётся напрямую

    return { id: s.id, name: s.name, type: s.type, value: s.value, cost, costPrice }
  })
  const servicesCost = services.reduce((sum, s) => sum + s.cost, 0)
  const servicesCostPrice = services.reduce((sum, s) => sum + s.costPrice, 0)

  // Итоговая себестоимость с учётом закупочной стоимости услуг
  const costWithVatFull = costWithVatBase + servicesCostPrice
  const inputVatFull    = Math.round(costWithVatFull * VAT / (100 + VAT))
  const costExVatFull   = costWithVatFull - inputVatFull

  let saleIncVat = baseSaleIncVat + servicesCost + saleFacet + saleTriplex

  // Применяем минимальную стоимость строки (per-piece × quantity)
  const minResolved = resolveMinLinePrice(mat.category, width, height, hasTempering, rates.minLine)
  let minPriceApplied: boolean | undefined
  let minPriceReason:  MinPriceReason | undefined
  let originalLinePrice: number | undefined
  let minLinePrice:    number | undefined
  let minPriceDelta:   number | undefined

  // Минимум — только к стеклу с закалкой (владелец 25.11.2026): вырезы, отверстия, фацет,
  // триплекс и прочие услуги идут сверху, иначе на малой детали они бесплатны для клиента.
  if (minResolved && applyMinPrice) {
    const minTotal = minResolved.minPricePerPiece * quantity
    if (baseSaleIncVat < minTotal) {
      const extras      = saleIncVat - baseSaleIncVat
      originalLinePrice = saleIncVat
      minPriceDelta     = minTotal - baseSaleIncVat
      saleIncVat        = minTotal + extras
      minLinePrice      = saleIncVat
      minPriceApplied   = true
      minPriceReason    = minResolved.reason
    }
  }

  const saleExVat  = Math.round(saleIncVat * 100 / (100 + VAT))
  const outputVat  = saleIncVat - saleExVat

  // Наценка с учётом полных затрат включая услуги
  const margin = saleExVat > 0 ? Math.round((1 - costExVatFull / saleExVat) * 100) : 0

  return {
    materialId: mat.id, materialName: mat.name, category: mat.category,
    thickness: mat.thickness, width, height, quantity, wastePercent, hasTempering,
    hasFacet, facetTypeMm: hasFacet ? (facetTypeMm ?? null) : null, services,
    ...(hasTriplex ? {
      hasTriplex: true, triplexLayers: layers, costTriplex, saleTriplex,
      triplexGlasses: extraGlasses.map(g => ({ materialId: g.id, materialName: g.name, thickness: g.thickness })),
    } : {}),
    areaPiece, totalAreaNet, totalAreaBilled, perimeterM,
    ...(wholeSheets != null ? { wholeSheets } : {}),
    weightPerM2, totalWeight,
    costMaterial, costTempering, costFacet, costEdge, costTransport, costPackaging, saleFacet,
    costWithVat: costWithVatFull, inputVat: inputVatFull, costExVat: costExVatFull,
    pricePerM2, margin, vatRate: VAT, servicesCost, baseSaleExVat,
    saleExVat, outputVat, saleIncVat,
    ...(applyMinPrice ? {} : { applyMinPrice: false }),
    ...(minPriceApplied ? { minPriceApplied, minPriceReason, originalLinePrice, minLinePrice, minPriceDelta } : {}),
  }
}

// Пересчёт позиции под новый процент расхода (авторасход из раскроя). Меняет
// ТОЛЬКО зависящие от расхода поля: billed-площадь, себестоимость материала и
// производные (НДС к вычету, себест. без НДС, маржа). Цена клиенту (saleIncVat)
// не трогается — она из прайса и от расхода не зависит. costPerM2 берём из уже
// посчитанной позиции (costMaterial / totalAreaBilled), не пересобирая calcItem.
export function applyAutoWaste(item: B2BOrderItem, wastePercent: number): B2BOrderItem {
  const net = item.totalAreaNet
  if (net <= 0 || item.totalAreaBilled <= 0 || wastePercent < 0) return item
  const costPerM2      = item.costMaterial / item.totalAreaBilled
  const newBilled      = Math.round(net * (1 + wastePercent / 100) * 10000) / 10000
  const newCostMaterial = Math.round(newBilled * costPerM2)
  const dCost          = newCostMaterial - item.costMaterial
  const newCostWithVat = item.costWithVat + dCost
  const newInputVat    = Math.round(newCostWithVat * VAT / (100 + VAT))
  const newCostExVat   = newCostWithVat - newInputVat
  const newMargin      = item.saleExVat > 0 ? Math.round((1 - newCostExVat / item.saleExVat) * 100) : item.margin
  return {
    ...item, wastePercent,
    totalAreaBilled: newBilled, costMaterial: newCostMaterial,
    costWithVat: newCostWithVat, inputVat: newInputVat, costExVat: newCostExVat, margin: newMargin,
  }
}

export function calcTotals(items: B2BOrderItem[], discountPercent: number): B2BOrderTotals {
  const totalAreaNet       = r3(items.reduce((s, i) => s + i.totalAreaNet, 0))
  const totalWeight        = r2(items.reduce((s, i) => s + i.totalWeight, 0))
  const totalCostExVat     = Math.round(items.reduce((s, i) => s + i.costExVat, 0))
  const totalInputVat      = Math.round(items.reduce((s, i) => s + i.inputVat, 0))
  const totalCostWithVat   = totalCostExVat + totalInputVat
  const totalSaleExVat     = Math.round(items.reduce((s, i) => s + i.saleExVat, 0))
  const totalOutputVat     = Math.round(items.reduce((s, i) => s + i.outputVat, 0))
  const totalSaleIncVat    = totalSaleExVat + totalOutputVat
  // С ручными ценами итог собирается построчно (скидка к ним не применяется
  // повторно — договорная цена конечна); без них — прежняя формула от суммы,
  // чтобы копейки округления в старых просчётах не поехали
  const perItemTotals      = items.some(i => i.manualTotal != null || i.clientPriced)
  const totalAfterDiscount = perItemTotals
    ? items.reduce((s, i) => s + effectiveItemTotal(i, discountPercent), 0)
    : Math.round(totalSaleIncVat * (1 - discountPercent / 100))
  // Прибыль и НДС считаем от суммы, которую клиент реально платит (после скидки
  // и договорных цен), и в ОДНОЙ базе — без НДС. Раньше прибыль была
  // «итог с НДС минус себестоимость с НДС», то есть включала НДС к уплате:
  // на экране она стояла ровно на эту величину выше правды, а строкой выше
  // тот же НДС был напечатан отдельно.
  const totalSaleExVatAfterDiscount = Math.round(totalAfterDiscount * 100 / (100 + VAT))
  const outputVatAfterDiscount      = totalAfterDiscount - totalSaleExVatAfterDiscount
  const vatToState         = outputVatAfterDiscount - totalInputVat
  const profit             = totalSaleExVatAfterDiscount - totalCostExVat

  return {
    totalAreaNet, totalWeight,
    totalCostExVat, totalInputVat, totalCostWithVat,
    totalSaleExVat, totalOutputVat, totalSaleIncVat,
    totalAfterDiscount, totalSaleExVatAfterDiscount, vatToState, profit,
  }
}

function r2(n: number) { return Math.round(n * 100) / 100 }
function r3(n: number) { return Math.round(n * 1000) / 1000 }
function r4(n: number) { return Math.round(n * 10000) / 10000 }
