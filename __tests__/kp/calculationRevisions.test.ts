import { describe, expect, it } from 'vitest'
import { calculationFamilies } from '@/lib/kp/calculationRevisions'
import { kpItemsFromCalcs } from '@/lib/kp/fromQuick'

const c = (id: number, parent_calc_id: number | null, final_price = 0, date = `2026-12-${String(id).padStart(2, '0')}T12:00:00Z`) => ({
  id, parent_calc_id, final_price, created_at: date, product_type: 'shower', label: `Расчёт №${id}`,
})

describe('версии расчёта в черновике КП', () => {
  it('100 000 → 110 000 не суммирует; не отбрасывает независимый расчёт того же изделия', () => {
    const families = calculationFamilies([c(1, null, 100000), c(2, 1, 110000), c(3, null, 20000)])
    expect(families.map(f => f.versions.map(v => v.id))).toEqual([[2, 1], [3]])
    const proposed = kpItemsFromCalcs(families.map(f => f.latest))
    expect(proposed.items.map(i => i.sum)).toEqual([110000, 20000])
    expect(proposed.total).toBe(130000)
    const originalChosenManually = kpItemsFromCalcs(families.map(f => f.versions.at(-1)!))
    expect(originalChosenManually.total).toBe(120000)
  })

  it('в ветвящейся истории предлагает одного свежего потомка, но сохраняет альтернативы', () => {
    const root = c(1, null)
    const firstBranch = c(2, 1)
    const latestBranch = c(4, 1)
    // Порядок в ответе API и id не подменяют время версии.
    const datedOlder = c(5, 2, 0, '2026-12-03T14:00:00+03:00')
    const [f] = calculationFamilies([datedOlder, firstBranch, latestBranch, root])
    expect(f.latest.id).toBe(4)
    expect(f.versions.map(v => v.id)).toEqual([4, 5, 2, 1])
  })

  it('объединяет видимые версии с общим отсутствующим родителем, не склеивает остальные', () => {
    const families = calculationFamilies([c(2, 99), c(3, 99), c(4, 98), c(8, null)])
    expect(families.map(f => [f.key, f.latest.id])).toEqual([[99, 3], [98, 4], [8, 8]])
  })

  it('не зацикливается при повреждённых связях и не дублирует строки', () => {
    const families = calculationFamilies([c(2, 3), c(3, 2), c(4, 4)])
    expect(families.map(f => f.latest.id)).toEqual([3, 4])
  })
})
