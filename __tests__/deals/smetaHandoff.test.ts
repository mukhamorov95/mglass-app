import { describe, it, expect } from 'vitest'
import { IP_RATES, estimate, priceAtMargin } from '@/lib/smeta'
import { briefMissing, kpContentFromSmeta, priceDealLines, SmetaInputError, type DealBrief, type SmetaLineInput } from '@/lib/deals/smetaHandoff'

const brief = (p: Partial<DealBrief> = {}): DealBrief => ({
  deal: { id: 1, client_name: 'Анна', phone: '+7', address: 'Москва, ул. Тверская, 1', product: 'Душевая', stage: null, source: null, manager: null, price: null, created_at: '2026-12-01' },
  measures: [], files: [], calculations: [], notes: [], site_configs: [], documents: { kps: [], contracts: [] }, ...p,
})

describe('проверка агента продаж (пакет сделки)', () => {
  it('без адреса и размеров — блокирует смету', () => {
    const m = briefMissing(brief({ deal: { ...brief().deal, address: '' } }))
    expect(m.filter(x => x.blocking).map(x => x.key)).toEqual(['address', 'sizes'])
  })
  it('замер с итогом — размеры есть, предупреждений нет', () => {
    const m = briefMissing(brief({ measures: [{ status: 'done', scheduled_at: null, scope: 'душевая', result_note: '1450×2200', measurer: null, photos: [] }] }))
    expect(m).toEqual([])
  })
  it('размеры в заметке к заявке — смета не блокируется и лишнего не показываем', () => {
    expect(briefMissing(brief(), 'Зеркало в ванную 1200×800 мм, фацет 20 мм')).toEqual([])
    expect(briefMissing(brief(), '1450 x 2200')).toEqual([])
    expect(briefMissing(brief({ deal: { ...brief().deal, product: null } }), 'зеркало 120*80 см')).toEqual([])
  })
  it('размеры в заметках сделки тоже считаются', () => {
    expect(briefMissing(brief({ notes: [{ text: 'клиент сказал 900х2000', at: '2026-12-01', author: null }] }))).toEqual([])
  })
  it('заметка без размеров — размеры по-прежнему нужны', () => {
    expect(briefMissing(brief(), 'фацет 20 мм, монтаж').map(x => x.key)).toEqual(['sizes'])
  })
  it('конфигурация с сайта заменяет и размеры, и изделие', () => {
    const m = briefMissing(brief({ deal: { ...brief().deal, product: null }, site_configs: [{ model: 'M4' }] }))
    expect(m.some(x => x.blocking)).toBe(false)
  })
})

// Душевая 0245-подобная: стекло, фурнитура, чертёж, замер; монтаж и доставка — отдельные позиции.
const SHOWER = 'Душевая перегородка 1450×2200'
const lines: SmetaLineInput[] = [
  { item: SHOWER, label: 'Стекло 8 мм закалка', amount: 21000 },
  { item: SHOWER, label: 'Фурнитура', amount: 14000 },
  { item: SHOWER, label: 'Чертёж', amount: 1500 },
  { item: SHOWER, label: 'Замер', amount: 3125 },
  { item: 'Монтаж', label: 'Монтаж 2 стекла', amount: 13000, group: 'install' },
  { item: 'Доставка', label: 'Доставка по Москве', amount: 5000, group: 'delivery' },
]

describe('смета сметчика по сделке — цену считает код', () => {
  const s = priceDealLines(lines, IP_RATES, { [SHOWER]: { dimensions: '1450×2200' } })

  it('одна маржа на заказ: сумма позиций = цена всего заказа при 40% (до округления строк)', () => {
    const whole = priceAtMargin(s.estimate.costNet, IP_RATES.margin.target.product, IP_RATES.tax, s.estimate.percentsPct)!
    expect(Math.abs(s.priceTarget - whole)).toBeLessThanOrEqual(10 * s.items.length)
    expect(s.targetPct).toBe(IP_RATES.margin.target.product)
  })
  it('маржа при цене КП — не ниже цели', () => {
    const at = estimate({ entity: 'ip', tax: IP_RATES.tax, lines: s.estimate.lines.filter(l => l.key !== 'defect'), percents: IP_RATES.percents, defectPct: IP_RATES.defectPct, margin: IP_RATES.margin, price: s.priceTarget }).atPrice!
    expect(at.marginPct).toBeGreaterThanOrEqual(IP_RATES.margin.target.product - 0.1)
  })
  it('минимум ниже цены клиенту', () => {
    expect(s.priceMin).toBeLessThan(s.priceTarget)
  })
  it('монтаж и доставка — отдельные позиции КП с прежними названиями', () => {
    expect(s.items.map(i => `${i.name}:${i.group}`)).toEqual([`${SHOWER}:product`, 'Монтаж:install', 'Доставка:delivery'])
    const kp = kpContentFromSmeta(s, { name: 'Анна', phone: '+7', address: 'Москва' })
    expect(kp.total).toBe(String(s.priceTarget))
    expect(kp.items.reduce((t, i) => t + Number(i.sum), 0)).toBe(s.priceTarget)
    expect(kp.items[0].dimensions).toBe('1450×2200')
  })
  it('КП для клиента — без себестоимости и маржи', () => {
    const kp = JSON.stringify(kpContentFromSmeta(s, { name: 'Анна', phone: '+7', address: 'Москва' }))
    for (const k of ['cost', 'margin', 'priceMin', 'lines', 'Стекло 8 мм', 'Фурнитура']) expect(kp).not.toContain(k)
  })
  it('брак ложится только на изделия', () => {
    const noDefect = priceDealLines(lines, { ...IP_RATES, defectPct: 0 })
    expect(s.items[1].sum).toBe(noDefect.items[1].sum)
    expect(s.items[0].sum).toBeGreaterThan(noDefect.items[0].sum)
  })
  it('изделие у ООО (defect_included): брак второй раз не начисляется', () => {
    const ooo: SmetaLineInput[] = [{ item: 'Зеркало 800×1000', label: 'Изделие у ООО (B2B −20%)', amount: 5000, defectIncluded: true }]
    const a = priceDealLines(ooo, IP_RATES)
    const b = priceDealLines(ooo, { ...IP_RATES, defectPct: 0 })
    expect(a.items[0].sum).toBe(b.items[0].sum)
    expect(a.estimate.lines.some(l => l.key === 'defect')).toBe(false)
    // В смешанной смете брак — только на свои закупки.
    const mixed = priceDealLines([...ooo, { item: 'Зеркало 800×1000', label: 'Кронштейн', amount: 1000 }], IP_RATES)
    expect(mixed.estimate.lines.find(l => l.key === 'defect')?.amount).toBe(Math.round(1000 * IP_RATES.defectPct! / 100))
  })
  it('строка «… изделие у ООО …» без флага — брак тоже не удваивается', () => {
    const a = priceDealLines([{ item: 'Зеркало', label: 'Металлическая рама — изделие у ООО (B2B −20%)', amount: 11972 }], IP_RATES)
    expect(a.estimate.lines.some(l => l.key === 'defect')).toBe(false)
  })
  it('строка «Брак и переделки» из shower_quote не удваивает брак', () => {
    const withDefect = priceDealLines([...lines, { item: SHOWER, label: 'Брак и переделки', amount: 399 }], IP_RATES)
    expect(withDefect.priceTarget).toBe(s.priceTarget)
  })
  it('своя операция цеха видна, но в цену не идёт', () => {
    const withOwn = priceDealLines([...lines, { item: SHOWER, label: 'Кромка (цех)', amount: 4000, own: true }], IP_RATES)
    expect(withOwn.priceTarget).toBe(s.priceTarget)
  })
  it('монтаж под другим названием — ошибка: договор не разделит сумму', () => {
    expect(() => priceDealLines([{ item: 'Работы', label: 'Монтаж', amount: 5000, group: 'install' }, ...lines.slice(0, 2)], IP_RATES)).toThrow(SmetaInputError)
  })
  it('пустые и нулевые строки — ошибка, а не тихий ноль', () => {
    expect(() => priceDealLines([], IP_RATES)).toThrow(SmetaInputError)
    expect(() => priceDealLines([...lines, { item: SHOWER, label: 'Петли', amount: 0 }], IP_RATES)).toThrow(SmetaInputError)
  })
})

describe('смета по фото с габаритами', () => {
  it('есть фото в сделке — размеры не блокируют: сметчик снимет их с картинки', () => {
    const m = briefMissing(brief({ deal: { ...brief().deal, product: null }, files: [{ name: 'эскиз.jpg', url: 'https://x/e.jpg', kind: 'drawing' }] }))
    expect(m.some(x => x.blocking)).toBe(false)
    expect(m.find(x => x.key === 'sizes')?.label).toContain('по фото')
  })
  it('фото замера тоже считается картинкой', () => {
    const m = briefMissing(brief({ measures: [{ status: 'scheduled', scheduled_at: null, scope: null, result_note: null, measurer: null, photos: ['https://x/p.jpg'] }] }))
    expect(m.find(x => x.key === 'sizes')?.blocking).toBe(false)
  })
})
