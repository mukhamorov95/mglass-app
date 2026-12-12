import { describe, expect, it } from 'vitest'
import { type Entry, weekly } from '@/lib/agents/weekly'
import { OWNER_AGENTS } from '@/lib/agents/registry'

const now = new Date('2026-12-12T05:30:00Z')
const row: Entry = { id: 1, custom_number: null, client_name: 'Client', launched_at: '2026-12-05', total_after_discount: 200, total_sale_inc_vat: 300, notes: null }

describe('Отчёт владельца', () => {
  it('исключает текущий день, считает по Москве и не удваивает оплату', () => {
    const report = weekly([
      { ...row, notes: JSON.stringify({payment_status:'paid', paid_at:'2026-12-04T21:00:00Z', stages:{invoice_paid:'2026-12-05'}}) },
      { ...row, launched_at:'2026-12-04', notes:{stages:{invoice_paid:'2026-12-04'}} },
      { ...row, launched_at:'2026-12-12', notes:{payment_status:'paid',paid_at:'2026-12-11T21:00:00Z'} },
    ], now)
    expect(report.current).toEqual({launches:1,marked:1,amount:200})
    expect(report.previous).toEqual(report.current)
  })
  it('исключает тесты, свои заказы и шаблоны', () => {
    expect(weekly([{ ...row, custom_number:'ТЕСТ-WBG-002' }, { ...row, client_name:'M GLASS' },{...row, notes:{is_template:true}}],now).current.launches).toBe(0)
  })
  it('видит позднюю отметку на старом заказе и сообщает о пропусках', () => {
    const report = weekly([{...row,launched_at:'2025-01-01',notes:{stages:{invoice_paid:'2026-12-06'}}},{...row,notes:'broken'}],now)
    expect(report.current.marked).toBe(1)
    expect(report.unreadable).toBe(1)
    expect(report.action).toContain('Проверить отметки')
  })
  it('оставляет только рабочие роли на экране', () => {
    expect(OWNER_AGENTS.map(a=>a.key)).toEqual(['morning-briefing','recommendations','ceo','production','sales-monitor','smetchik','ivan'])
  })
})
