import { describe, it, expect } from 'vitest'
import { documentSteps, newContractHref, type DocKp, type DocContract, type DocInvoice } from '@/lib/b2c/dealDocuments'

const kp: DocKp = { id: 7, number: '0245', total: 126700, status: 'sent', created_at: '2026-12-01T10:00:00Z' }
const contract: DocContract = { id: 3, number: '0245', total: 126700, status: 'draft', created_at: '2026-12-02T10:00:00Z', kp_id: 7 }
const inv = (p: Partial<DocInvoice>): DocInvoice => ({ id: 1, amount: 60000, state: 'issued', paid: 0, due_at: null, ...p })
const base = { kps: [] as DocKp[], contracts: [] as DocContract[], invoices: [] as DocInvoice[], money: null, won: false }
const states = (s: ReturnType<typeof documentSteps>) => s.map(x => `${x.key}:${x.state}`).join(' ')

describe('меню «Документы» сделки', () => {
  it('пустая сделка: следующий шаг — КП, остальное ждёт', () => {
    expect(states(documentSteps(base))).toBe('kp:todo contract:none invoice:none act:none')
  })
  it('есть КП — предлагает договор из него', () => {
    const s = documentSteps({ ...base, kps: [kp] })
    expect(states(s)).toBe('kp:done contract:todo invoice:none act:none')
    expect(s[1].hint).toContain('0245')
  })
  it('договор без счёта — счёт к выставлению, акт после монтажа', () => {
    const s = documentSteps({ ...base, kps: [kp], contracts: [contract] })
    expect(states(s)).toBe('kp:done contract:done invoice:todo act:none')
    expect(s[3].status).toBe('после монтажа')
  })
  it('выставленный счёт — ждём оплату; отменённые не считаются', () => {
    const s = documentSteps({ ...base, kps: [kp], contracts: [contract], invoices: [inv({}), inv({ id: 2, state: 'cancelled' })] })
    expect(s[2].state).toBe('progress')
    expect(s[2].status).toContain('60')
  })
  it('частичная оплата по деньгам сделки — остаток', () => {
    const s = documentSteps({ ...base, kps: [kp], contracts: [contract], money: { value: 126700, paid: 60000, remaining: 66700 } })
    expect(s[2].state).toBe('progress')
    expect(s[2].hint).toContain('66')
  })
  it('оплачено полностью и сделка реализована — акт можно подписывать', () => {
    const s = documentSteps({ ...base, kps: [kp], contracts: [contract], money: { value: 126700, paid: 126700, remaining: 0 }, won: true })
    expect(states(s)).toBe('kp:done contract:done invoice:done act:todo')
  })
  it('без денег сделки: все счета оплачены — шаг закрыт', () => {
    const s = documentSteps({ ...base, kps: [kp], contracts: [contract], invoices: [inv({ state: 'paid', paid: 60000 })] })
    expect(s[2].state).toBe('done')
  })
  it('ссылка на договор несёт сделку, КП и клиента', () => {
    const u = new URL(newContractHref(12, 7, { name: 'Иванов', phone: '+79990000000' }), 'https://x')
    expect(u.pathname).toBe('/contracts')
    expect(Object.fromEntries(u.searchParams)).toEqual({ deal: '12', kp: '7', fio: 'Иванов', phone: '+79990000000' })
  })
})
