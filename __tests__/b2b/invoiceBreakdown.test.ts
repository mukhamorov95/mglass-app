import { describe, expect, it } from 'vitest'
import { invoiceBreakdown, mergeInvoiceOrders, type InvoiceOrder } from '@/lib/b2b/invoiceMath'

// Разбивка объединённого счёта по заказам (владелец 03.12.2026): счёт один, УПД выписывается на
// каждый заказ отдельно — значит суммы заказов и их НДС должны стоять в самом счёте и сходиться
// с его итогом копейка в копейку.

const order = (id: number, no: string, over: Partial<InvoiceOrder> = {}): InvoiceOrder & { no: string; theirNo?: string | null } => ({
  id, no, custom_number: no, discount_percent: 0,
  items: [{ materialName: 'Стекло', quantity: 1, saleIncVat: 1000 }],
  total_sale_inc_vat: 1000, total_after_discount: 1000,
  notes: null, created_at: '2026-12-01T00:00:00Z', ...over,
})

describe('invoiceBreakdown', () => {
  it('у каждого заказа — свой номер, число позиций, сумма и НДС', () => {
    const rows = invoiceBreakdown([order(1, '05970'), order(2, '05973', { theirNo: 'A-7' } as Partial<InvoiceOrder>)])
    expect(rows.map(r => r.no)).toEqual(['05970', '05973'])
    expect(rows[0]).toMatchObject({ positions: 1, total: 1000, vat: 180.33 })
    expect(rows[1].theirNo).toBe('A-7')
  })

  it('сумма НДС строк равна НДС счёта — копейку округления сажаем в последнюю строку', () => {
    const rows = invoiceBreakdown([order(1, '05970'), order(2, '05973'), order(3, '05974')])
    const total = rows.reduce((s, r) => s + r.total, 0)
    const vatOfInvoice = Math.round(total * 22 / 122 * 100) / 100
    expect(Math.round(rows.reduce((s, r) => s + r.vat, 0) * 100) / 100).toBe(vatOfInvoice)
  })

  it('скидка заказа уже учтена: в разбивке стоит сумма к оплате, а не прайсовая', () => {
    const [row] = invoiceBreakdown([order(1, '05970', { discount_percent: 10, total_after_discount: 900 })])
    expect(row.total).toBe(900)
  })

  it('итог разбивки = итог счёта: ту же сумму собирает mergeInvoiceOrders', () => {
    const orders = [order(1, '05970'), order(2, '05973', { total_after_discount: 1234.56, total_sale_inc_vat: 1234.56 })]
    const merged = mergeInvoiceOrders(orders, { id: 9, invoiceNo: '05970–05973', issuedAt: '2026-12-03T00:00:00Z' })
    const rows = invoiceBreakdown(orders)
    expect(Math.round(rows.reduce((s, r) => s + r.total, 0) * 100) / 100).toBe(merged.total_after_discount)
  })

  it('строки счёта помечены номером своего заказа — по нему документ их группирует', () => {
    const merged = mergeInvoiceOrders([
      order(1, '05970', { items: [{ saleIncVat: 600 }, { saleIncVat: 400 }] }),
      order(2, '05973'),
    ], { id: 9, invoiceNo: '05970–05973', issuedAt: '2026-12-03T00:00:00Z' })
    expect(merged.items.map(i => i.orderNo)).toEqual(['05970', '05970', '05973'])
    // Номер заказа живёт полем, а не припиской к комментарию строки.
    expect(merged.items.every(i => !(i.comment ?? '').includes('заказ'))).toBe(true)
  })
})
