import { describe, it, expect } from 'vitest'
import { ACCOUNTING_GROUPS, ACCOUNTING_TABS, groupOfTab, tabItem } from '@/lib/accounting/sections'

describe('группы вкладок бухгалтерии (У1)', () => {
  const all = ACCOUNTING_GROUPS.flatMap(g => g.items.map(i => i.key))

  it('ни один экран не потерян при перекладке меню', () => {
    expect([...all].sort()).toEqual([...ACCOUNTING_TABS].sort())
  })

  it('экран лежит ровно в одной группе', () => {
    expect(new Set(all).size).toBe(all.length)
  })

  it('у каждого экрана есть подпись и подсказка', () => {
    for (const i of ACCOUNTING_GROUPS.flatMap(g => g.items)) {
      expect(i.label.trim().length).toBeGreaterThan(2)
      expect(i.hint.trim().length).toBeGreaterThan(10)
    }
  })

  it('день начинается с очереди: первая группа — «Сегодня», первый экран — «Ждут действия»', () => {
    expect(ACCOUNTING_GROUPS[0].items[0].key).toBe('queue')
  })

  it('по экрану находится его группа, а неизвестный ключ не ломает меню', () => {
    expect(groupOfTab('taxes').key).toBe('duties')
    expect(groupOfTab('чего-нет').key).toBe('today')
    expect(tabItem('bank')?.label).toBe('Выписка')
    expect(tabItem('чего-нет')).toBe(null)
  })

  it('ни одна группа не разрослась так, что её снова надо прокручивать', () => {
    for (const g of ACCOUNTING_GROUPS) expect(g.items.length).toBeLessThanOrEqual(5)
  })
})
