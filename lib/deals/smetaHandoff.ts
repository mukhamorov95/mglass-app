// Передача сделки сметчику: CRM → агент продаж → агент-сметчик → черновик КП.
//
//   1. Менеджер (или агент продаж) жмёт «Передать сметчику» в карточке. Сервер собирает
//      пакет сделки из CRM (клиент, адрес, замер, чертёж, расчёты, договорённости) и
//      проверяет его кодом: чего не хватает для сметы — список missing. Это и есть
//      проверка агента продаж: без адреса, размеров и чертежа смета будет гаданием.
//   2. Сметчик (Claude через коннектор или владелец) читает пакет и отдаёт строки
//      себестоимости по позициям КП. Цену считает только этот модуль формулой lib/smeta
//      от ИП: одна маржа на весь заказ (цель 40%, минимум 30%), как в конфигураторе.
//      Модель цену не называет (docs/WORKING_RULES.md §1.2).
//   3. Из позиций собирается черновик КП в сделке. Монтаж и доставка — отдельными
//      строками с такими названиями: договор делит сумму по названиям строк КП.
//
// Модуль чистый: без базы и экранов. Себестоимость отсюда видят только роли с правом
// (lib/configurator/costAccess) — решает вызывающий.

import { estimate, priceAtMargin, type CostLine, type Estimate, type Group, type SmetaRates } from '@/lib/smeta'

// ── Пакет сделки ─────────────────────────────────────────────────────────────

export type DealBrief = {
  deal: {
    id: number; client_name: string | null; phone: string | null; address: string | null
    product: string | null; stage: string | null; source: string | null; manager: string | null
    price: number | null; created_at: string
  }
  measures: { status: string; scheduled_at: string | null; scope: string | null; result_note: string | null; measurer: string | null; photos: string[] }[]
  files: { name: string | null; url: string; kind: string }[]
  calculations: { id: number; product_type: string; final_price: number | null; input: Record<string, unknown> | null }[]
  notes: { text: string; at: string; author: string | null }[]
  site_configs: Record<string, unknown>[]       // конфигурация с сайта/3D-конфигуратора, если заявка пришла оттуда
  documents: { kps: { id: number; number: string; total: number | null }[]; contracts: { id: number; number: string; total: number | null }[] }
}

export type MissingItem = { key: string; label: string; blocking: boolean }

// Габариты текстом: «1200×800», «1450 x 2200», «120*80». Менеджер часто пишет их
// в заметке к заявке или в изделии — это такие же размеры, как итог замера.
const SIZE_RE = /\d{2,4}(?:[.,]\d)?\s*(?:мм|см)?\s*[×xх*]\s*\d{2,4}/i
export const textHasSizes = (t: string | null | undefined) => SIZE_RE.test(t ?? '')

// Проверка агента продаж: что нужно сметчику, чтобы смета была сметой.
// blocking — без этого не считать; остальное — посчитать можно, но с оговоркой.
// requestNote — заметка менеджера к заявке «Передать сметчику».
// Когда для сметы всего хватает, список пуст: лишних предупреждений менеджеру не показываем.
export function briefMissing(b: DealBrief, requestNote?: string | null): MissingItem[] {
  const out: MissingItem[] = []
  const done = b.measures.filter(m => m.status === 'done')
  const hasSizes = done.some(m => (m.result_note ?? '').trim() || m.photos.length)
    || b.calculations.some(c => c.input && Object.keys(c.input).length > 0)
    || b.site_configs.length > 0
    || textHasSizes(requestNote) || textHasSizes(b.deal.product)
    || b.notes.some(n => textHasSizes(n.text))
  if (!(b.deal.address ?? '').trim()) out.push({ key: 'address', label: 'Адрес объекта (доставка, замер, монтаж)', blocking: true })
  // Фото или эскиз с габаритами — размеры снимет сметчик по картинке и спросит, что неясно.
  const hasPicture = b.files.length > 0 || b.measures.some(m => m.photos.length > 0)
  if (!hasSizes && hasPicture) out.push({ key: 'sizes', label: 'Размеры — по фото: сметчик снимет их с картинки и задаст вопросы', blocking: false })
  else if (!hasSizes) out.push({ key: 'sizes', label: 'Размеры: фото или эскиз с габаритами, замер, расчёт в калькуляторе или конфигурация с сайта', blocking: true })
  if (!(b.deal.product ?? '').trim() && b.calculations.length === 0 && b.site_configs.length === 0 && !hasPicture && !textHasSizes(requestNote)) {
    out.push({ key: 'product', label: 'Что делаем: изделие, стекло, фурнитура', blocking: true })
  }
  // «Замер не проведён» и «нет чертежа» раньше показывались всегда. Если размеры есть —
  // смете они не мешают, и менеджеру это лишний шум; оговорку сметчик пишет в смете сам.
  return out
}

// ── Смета по позициям ────────────────────────────────────────────────────────

// Строка себестоимости от сметчика. item — позиция КП, к которой она относится
// («Душевая перегородка 1450×2200», «Монтаж», «Доставка»).
export type SmetaLineInput = {
  item: string
  label: string
  amount: number            // ₽ как платим
  group?: Group             // монтаж и доставка — свои группы
  own?: boolean             // своя операция цеха на окладе: видна, но не переменная
  defectIncluded?: boolean  // брак уже в цене (изделие у ООО, factory_cost): второй раз не считаем
  how?: string
}

export type ClientItem = { name: string; desc?: string; dimensions?: string; qty: number; price: number; sum: number; group: Group }

export type DealSmeta = {
  entity: 'ip'
  targetPct: number
  minPct: number
  priceTarget: number       // чек клиента с НДС при цели — сумма позиций КП
  priceMin: number          // весь заказ на минимальной марже — ниже только с согласия владельца
  cost: number              // переменные с браком
  items: ClientItem[]       // позиции КП, цена каждой — от её себестоимости при той же марже
  lines: (SmetaLineInput & { amount: number })[]
  missing: string[]
  ratesAsOf: string
}

export class SmetaInputError extends Error {}

export const roundTen = (n: number) => Math.round(n / 10) * 10
const DEFECT_LABEL = /^брак(\s|$)/i
// Изделие, купленное у ООО (factory_cost: «Изделие у ООО (B2B −20%)»): брак уже в цене ООО.
// По названию строки, а не только по флагу: прогон 4 — модель флаг не передала, брак лёг дважды.
const boughtFromOoo = (l: SmetaLineInput) => l.defectIncluded === true || /изделие у ООО/i.test(String(l.label ?? ''))

export function priceDealLines(
  input: SmetaLineInput[],
  rates: SmetaRates,
  meta: Record<string, { desc?: string; dimensions?: string; qty?: number }> = {},
): DealSmeta & { estimate: Estimate } {
  // Брак считает приложение (rates.defectPct). Строка «Брак и переделки», перенесённая из
  // shower_quote (прогон 4, 09.12.2026), начислила бы его второй раз — её не берём.
  const lines = input
    .filter(l => !DEFECT_LABEL.test(String(l.label ?? '').trim()))
    .map(l => ({ ...l, item: String(l.item ?? '').trim(), label: String(l.label ?? '').trim(), amount: Math.round(Number(l.amount)) }))
    .filter(l => l.item && l.label && Number.isFinite(l.amount) && l.amount > 0)
  if (lines.length === 0) throw new SmetaInputError('Нет строк себестоимости: нужны item, label и amount > 0')
  if (lines.length !== input.filter(l => !DEFECT_LABEL.test(String(l.label ?? '').trim())).length) throw new SmetaInputError('Есть строки без позиции, названия или с суммой ≤ 0 — проверьте смету')

  const targetPct = rates.margin.target.product
  const minPct = rates.margin.min
  const core: CostLine[] = lines.map((l, i) => ({ key: `l${i}`, label: l.label, group: l.group ?? 'product', amount: l.amount, own: l.own, defectIncluded: boughtFromOoo(l), how: l.how }))
  const est = estimate({
    entity: 'ip', tax: rates.tax, lines: core, percents: rates.percents, defectPct: rates.defectPct,
    margin: { target: { product: targetPct, install: targetPct, delivery: targetPct }, min: minPct, floor: rates.margin.floor },
  })

  // Брак — доля переменных изделий; раскладываем на позиции-изделия пропорционально.
  const defect = est.lines.find(l => l.key === 'defect')?.amount ?? 0
  const variable = lines.filter(l => !l.own)
  const takesDefect = (l: SmetaLineInput) => (l.group ?? 'product') === 'product' && !boughtFromOoo(l)
  const productTotal = variable.filter(takesDefect).reduce((s, l) => s + l.amount, 0)

  // Позиции в порядке первого упоминания. У ИП входного НДС нет: costNet = сумме строк.
  const order: string[] = []
  const byItem = new Map<string, { cost: number; group: Group }>()
  for (const l of variable) {
    if (!byItem.has(l.item)) { order.push(l.item); byItem.set(l.item, { cost: 0, group: l.group ?? 'product' }) }
    const it = byItem.get(l.item)!
    it.cost += l.amount
    if (takesDefect(l)) it.cost += productTotal > 0 ? defect * l.amount / productTotal : 0
    // Позиция с изделием — изделие; монтаж/доставка только если вся позиция из них.
    if ((l.group ?? 'product') === 'product') it.group = 'product'
  }

  const items: ClientItem[] = order.map(name => {
    const it = byItem.get(name)!
    const m = meta[name] ?? {}
    const qty = Math.max(1, Math.round(Number(m.qty) || 1))
    const sum = roundTen(priceAtMargin(it.cost, targetPct, rates.tax, est.percentsPct) ?? 0)
    return { name, ...(m.desc ? { desc: m.desc } : {}), ...(m.dimensions ? { dimensions: m.dimensions } : {}), qty, price: Math.round(sum / qty), sum, group: it.group }
  })
  // Договор делит сумму КП по названиям строк (app/contracts: /монтаж/, /доставк/).
  // Позиция монтажа или доставки с другим названием ушла бы в «изготовление».
  for (const i of items) {
    if (i.group === 'install' && !/монтаж/i.test(i.name)) throw new SmetaInputError(`Позиция «${i.name}» — монтаж: в названии должно быть слово «Монтаж»`)
    if (i.group === 'delivery' && !/доставк/i.test(i.name)) throw new SmetaInputError(`Позиция «${i.name}» — доставка: в названии должно быть слово «Доставка»`)
  }
  if (items.some(i => !(i.sum > 0))) throw new SmetaInputError('Цена не считается: проверьте ставки сметчика (сумма процентов ≥ 100%)')

  const priceTarget = items.reduce((s, i) => s + i.sum, 0)
  return {
    entity: 'ip', targetPct, minPct,
    priceTarget,
    priceMin: roundTen(est.priceForMin ?? 0),
    cost: Math.round(est.cost),
    items,
    lines,
    missing: est.missing,
    ratesAsOf: rates.asOf,
    estimate: est,
  }
}

// Содержимое черновика КП: формат app/kp (items: name/desc/qty/price/sum).
// Монтаж и доставка остаются отдельными строками — по их названиям договор делит сумму.
export function kpContentFromSmeta(s: DealSmeta, client: { name: string | null; phone: string | null; address: string | null }) {
  const items = s.items.map(i => ({
    name: i.name, desc: i.desc ?? '', ...(i.dimensions ? { dimensions: i.dimensions } : {}),
    qty: String(i.qty), price: String(i.price), sum: String(i.sum),
  }))
  return {
    title: (client.name || 'Коммерческое предложение').toUpperCase(),
    client_name: client.name ?? '', client_phone: client.phone ?? '', client_address: client.address ?? '',
    items, subtotal: String(s.priceTarget), total: String(s.priceTarget),
    source: 'smeta',
  }
}
