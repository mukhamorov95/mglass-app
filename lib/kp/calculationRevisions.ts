type Revision = { id: number; parent_calc_id: number | null; created_at: string }

export type CalculationFamily<T> = { key: number; versions: T[]; latest: T }

/**
 * Объединяем только по записанному parent_calc_id, не по похожим названиям,
 * клиенту или цене. Два пересчёта одного отсутствующего родителя тоже версии.
 */
export function calculationFamilies<T extends Revision>(calcs: T[]): CalculationFamily<T>[] {
  const links = new Map<number, number>()
  function root(id: number): number {
    const stack: number[] = []
    let parent = links.get(id)
    while (parent != null) { stack.push(id); id = parent; parent = links.get(id) }
    for (const child of stack) links.set(child, id)
    return id
  }
  const parents = new Set<number>()
  for (const c of calcs) {
    if (c.parent_calc_id == null || c.parent_calc_id === c.id) continue
    parents.add(c.parent_calc_id)
    const a = root(c.id)
    const b = root(c.parent_calc_id)
    if (a !== b) links.set(a, b)
  }
  const byRoot = new Map<number, T[]>()
  for (const c of calcs) {
    const key = root(c.id)
    const existing = byRoot.get(key)
    if (existing) existing.push(c)
    else byRoot.set(key, [c])
  }
  const stamp = (c: T) => Date.parse(c.created_at) || 0
  return Array.from(byRoot, ([key, group]) => {
    const versions = group.sort((a, b) => stamp(b) - stamp(a) || b.id - a.id)
    // Предыдущая версия никогда не предлагается как текущая, если её пересчёт
    // уже в сделке. Если пересчётов несколько, менеджер видит и выбирает ветку.
    return { key, versions, latest: versions.find(c => !parents.has(c.id)) ?? versions[0] }
  })
}
