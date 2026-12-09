// Справочник закупочных цен для сметчика. Прогон 09.12.2026: сметчик спросил менеджера
// цену зеркала серебро 4 мм и фацета 20 мм, хотя обе лежат в справочниках
// (glass_price_matrix: 820 ₽/м², facet_prices: 310 ₽/п.м). У него не было инструмента,
// чтобы их прочитать, а quick_calc фацет не считает и пишет «нет строки» про сборку.
// Теперь сначала smeta_prices, вопрос менеджеру — только если цены нет нигде.
//
// Только себестоимость (как платим). Цену клиенту считает lib/smeta, не модель.

import { createServiceClient } from '@/lib/supabase-service'
import type { ToolDef } from './tools'

export type PriceRow = {
  source: 'glass_matrix' | 'facet' | 'material' | 'service' | 'b2b_service'
  name: string
  cost: number
  unit: string
  note?: string
}

type MatrixRow = { name: string; category: string | null; price_type: string; waste_pct: number | null } & Record<string, unknown>
type FacetRow = { type_mm: number; cost_price: number | null; transport_cost: number | null }
type MaterialRow = { name: string; category: string | null; unit: string | null; cost_price: number | null; is_v2_only: boolean | null }
type ServiceRow = { name: string; unit: string | null; cost_price: number | null }
type B2bServiceRow = { name: string; unit_label: string | null; cost_price: number | null }

const THICK = [4, 5, 6, 8, 10, 12]
const n = (v: unknown) => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null)
const words = (q: string) => q.toLowerCase().replace(/ё/g, 'е').split(/[\s,;/]+/).map(w => w.replace(/[^\p{L}\p{N}]/gu, '')).filter(w => w.length >= 2)
const hay = (s: string) => s.toLowerCase().replace(/ё/g, 'е')

// Строка подходит, если в ней есть хотя бы одно слово запроса (основа слова: первые 5 букв,
// чтобы «зеркала»/«зеркало», «фацета»/«фацет» находили друг друга). Пустой запрос — всё.
export function matches(text: string, query: string): boolean {
  const ws = words(query)
  if (ws.length === 0) return true
  const h = hay(text)
  return ws.some(w => h.includes(w.length > 5 ? w.slice(0, 5) : w))
}

export function collectPrices(
  data: { matrix: MatrixRow[]; facets: FacetRow[]; materials: MaterialRow[]; services: ServiceRow[]; b2bServices: B2bServiceRow[] },
  query: string,
): PriceRow[] {
  const out: PriceRow[] = []
  // Стекло и зеркало по закупке: строка cost матрицы, цена по толщине.
  for (const r of data.matrix) {
    if (r.price_type !== 'cost') continue
    const kind = r.category === 'mirror' ? 'Зеркало' : 'Стекло'
    for (const t of THICK) {
      const cost = n(r[`t${t}`])
      if (!cost || cost <= 0) continue
      const name = `${kind} ${r.name} ${t} мм`
      if (!matches(`${name} ${r.category ?? ''}`, query)) continue
      out.push({ source: 'glass_matrix', name, cost, unit: 'м²', ...(r.waste_pct ? { note: `отход ${r.waste_pct}%` } : {}) })
    }
  }
  for (const f of data.facets) {
    const cost = (n(f.cost_price) ?? 0) + (n(f.transport_cost) ?? 0)
    const name = `Фацет ${f.type_mm} мм (подрядчик)`
    if (cost > 0 && matches(name, query)) out.push({ source: 'facet', name, cost, unit: 'п.м', note: 'по периметру; с доставкой к подрядчику' })
  }
  for (const m of data.materials) {
    const cost = n(m.cost_price)
    if (!cost || cost <= 0 || !matches(`${m.name} ${m.category ?? ''}`, query)) continue
    out.push({ source: 'material', name: m.name, cost, unit: m.unit ?? 'шт', ...(m.is_v2_only ? { note: 'строка нового расчёта (живой калькулятор её пока не видит)' } : {}) })
  }
  for (const s of data.services) {
    const cost = n(s.cost_price)
    if (cost && cost > 0 && matches(s.name, query)) out.push({ source: 'service', name: s.name.split(' — ')[0], cost, unit: s.unit ?? 'шт' })
  }
  for (const s of data.b2bServices) {
    const cost = n(s.cost_price)
    if (cost && cost > 0 && matches(s.name, query)) out.push({ source: 'b2b_service', name: s.name, cost, unit: s.unit_label ?? 'шт' })
  }
  return out
}

export const SMETA_PRICE_TOOLS: ToolDef[] = [
  {
    name: 'smeta_prices',
    title: 'Справочник закупочных цен',
    description: 'Себестоимость из справочников приложения: стекло и зеркало по толщине (₽/м², закупка), фацет по ширине (₽/п.м у подрядчика), материалы и комплектующие, услуги (монтаж, пескоструй, обработка). query — слова через пробел («зеркало серебро фацет клей»); пусто — весь справочник. Вызывай ДО smeta_ask: менеджеру задавай вопрос о цене только если её здесь нет. Строку сметы, взятую отсюда, помечай как из прайса.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
    readOnly: true,
    async run(a) {
      const db = createServiceClient()
      const [matrix, facets, materials, services, b2b] = await Promise.all([
        db.from('glass_price_matrix').select('*'),
        db.from('facet_prices').select('type_mm, cost_price, transport_cost').eq('active', true),
        db.from('materials').select('name, category, unit, cost_price, is_v2_only').eq('active', true),
        db.from('services').select('name, unit, cost_price').eq('active', true),
        db.from('b2b_services').select('name, unit_label, cost_price').eq('active', true),
      ])
      for (const r of [matrix, facets, materials, services, b2b]) if (r.error) throw new Error(r.error.message)
      const query = typeof a.query === 'string' ? a.query : ''
      const prices = collectPrices({
        matrix: (matrix.data ?? []) as MatrixRow[], facets: (facets.data ?? []) as FacetRow[],
        materials: (materials.data ?? []) as MaterialRow[], services: (services.data ?? []) as ServiceRow[],
        b2bServices: (b2b.data ?? []) as B2bServiceRow[],
      }, query)
      return { query, found: prices.length, prices: prices.slice(0, 120), ...(prices.length === 0 ? { hint: 'Цены нет в справочниках — спроси менеджера через smeta_ask.' } : {}) }
    },
  },
]
