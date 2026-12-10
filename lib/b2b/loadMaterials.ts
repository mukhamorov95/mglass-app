import type { SupabaseClient } from '@supabase/supabase-js'
import type { B2BMaterial } from '@/lib/types'

// Материалы B2B с продажной ценой — одним вызовом, для серверной стороны (сметчик,
// кроны, API).
//
// Зачем отдельный файл: в `b2b_materials` колонки `sale_price` НЕТ. Цена клиенту живёт
// в `glass_price_matrix` по колонке толщины (`t4`…`t10`), и сшивает их экран
// калькулятора у себя в компоненте. Сметчик читал справочник напрямую и получал
// `sale_price: undefined` → смета выходила на 0 ₽. Ноль в смете клиенту — худшее, что
// может отправить агент, поэтому источник цены здесь один и общий.
//
// Отход `waste_pct` тоже берётся из матрицы: она первоисточник, и её значение
// перекрывает запись материала.

type MatrixRow = {
  name: string
  category: string | null
  price_type: string
  waste_pct: number | null
  [k: string]: unknown
}

export type LoadedMaterials = {
  materials: B2BMaterial[]
  /** Материалы без продажной цены: считать по ним нельзя, но знать о них надо. */
  withoutPrice: string[]
}

export async function loadB2BMaterials(sb: SupabaseClient, keepArticles = false): Promise<LoadedMaterials> {
  const [matsRes, matrixRes] = await Promise.all([
    sb.from('b2b_materials').select('*').eq('active', true).order('category').order('name'),
    sb.from('glass_price_matrix').select('name,category,price_type,t4,t5,t6,t8,t10,waste_pct,sort_order'),
  ])
  if (matsRes.error) throw new Error(`b2b_materials: ${matsRes.error.message}`)
  // Без матрицы цены нет вовсе — молча отдать материалы значило бы отдать нули.
  if (matrixRes.error) throw new Error(`glass_price_matrix: ${matrixRes.error.message}`)

  const matrix = (matrixRes.data ?? []) as MatrixRow[]
  const rows = (matsRes.data ?? []) as B2BMaterial[]
  const withoutPrice: string[] = []

  const materials = rows.map(m => {
    const mm = Math.round(Number(m.thickness))
    const cat = m.category === 'зеркало' ? 'mirror' : 'glass'
    const sale = matrix.find(r => r.name === m.name && r.category === cat && r.price_type === 'sale')
    const cost = matrix.find(r => r.name === m.name && r.category === cat && r.price_type === 'cost')
    const price = sale ? (sale[`t${mm}`] as number | null) : null
    const waste = cost?.waste_pct ?? null
    if (!(price != null && price > 0)) withoutPrice.push(`${m.name} ${m.thickness} мм`)
    return {
      ...m,
      thickness: Number(m.thickness),
      cost_price: Number(m.cost_price),
      sale_price: price != null && price > 0 ? Number(price) : 0,
      ...(waste != null && waste > 0 ? { waste_percent: Number(waste), passthrough: false } : {}),
    } as B2BMaterial
  })

  if (keepArticles) return { materials, withoutPrice }

  // Дедуп как в калькуляторе менеджера: одна запись на имя+категорию+толщину,
  // побеждает та, у которой есть цена.
  const byKey = new Map<string, B2BMaterial>()
  for (const m of materials) {
    const k = `${m.name}|${m.category}|${m.thickness}`
    const prev = byKey.get(k)
    if (!prev || (m.sale_price ?? 0) > (prev.sale_price ?? 0)) byKey.set(k, m)
  }

  return { materials: [...byKey.values()], withoutPrice }
}
