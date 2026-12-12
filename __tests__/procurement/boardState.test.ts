import { describe, expect, it } from 'vitest'
import { procurementColumn, procurementNextStatus, procurementPaidTotal, procurementPayment } from '@/app/admin/procurement/boardState'

describe('procurement board readiness and pickup', () => {
  it.each([
    ['paid', 'sent_to_payment'],
    ['partially_paid', 'sent_to_payment'],
    ['waiting_payment', 'sent_to_payment'],
    ['pending_approval', 'invoice_received'],
    ['paid_ready', 'paid_ready'],
    ['picked_up', 'picked_up'],
    ['in_transit', 'in_transit'],
    ['received_date', 'invoice_received'],
  ])('puts %s in %s without asserting receipt into stock', (raw, column) => {
    expect(procurementColumn(raw)).toBe(column)
  })
  it('only reaches the ready and picked-up columns at explicit transitions', () => {
    expect(procurementNextStatus(procurementColumn('paid'))).toBe('paid_ready')
    expect(procurementNextStatus(procurementColumn('in_transit'))).toBe('picked_up')
    expect(procurementNextStatus('picked_up')).toBe('closed')
    expect(procurementNextStatus('closed')).toBeNull()
  })
})

describe('payment evidence is independent from readiness', () => {
  it('prefers the ledger without double-counting the legacy amount', () => {
    expect(procurementPaidTotal(300, [{ amount: 100 }, { amount: 200 }])).toBe(300)
    expect(procurementPaidTotal(300, [])).toBe(300)
    expect(procurementPaidTotal(null, [])).toBeNull()
  })
  it('decides badges using amounts and kopecks, not column or date', () => {
    expect(procurementPayment(300, 0)).toEqual({ state: 'unpaid', debt: 300 })
    expect(procurementPayment(300, 100)).toEqual({ state: 'partial', debt: 200 })
    expect(procurementPayment(300, 300)).toEqual({ state: 'paid', debt: 0 })
    expect(procurementPayment(300, null)).toEqual({ state: 'unknown-payment', debt: null })
    expect(procurementPayment(null, 300)).toEqual({ state: 'unknown-amount', debt: null })
    expect(procurementPayment(0.3, procurementPaidTotal(null, [{ amount: 0.1 }, { amount: 0.2 }]))).toEqual({ state: 'paid', debt: 0 })
  })
})
