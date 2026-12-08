import { describe, it, expect } from 'vitest'
import { updInvoiceRef, updPaymentDocs, type PayRefBankRow, type PayRefInvoice } from '@/lib/b2b/updPaymentRefs'
import { updBasisText, updPaymentText } from '@/lib/b2b/updView'

// Фикстура — настоящие образцы бухпрограммы (УПД 695–708 от 01.12.2026, Шовер Гласс) и
// соответствующие им строки прода: счета 05858…05988, объединённый счёт 05867–05965,
// платёжки выписки 1007/1008/1010/1011 и 1037. Проверяем, что приложение собирает ровно те же
// поля 5 и основания, что бухгалтер выписал руками.

const inv = (id: number, no: string, issued: string, orders: number[]): PayRefInvoice =>
  ({ id, invoice_no: no, issued_at: issued, order_ids: orders })

const INVOICES: PayRefInvoice[] = [
  inv(228, '05858', '2026-11-05', [5858]),
  inv(229, '05859', '2026-11-05', [5859]),
  inv(231, '05861', '2026-11-05', [5861]),
  inv(232, '05862', '2026-11-05', [5862]),
  inv(240, '05876', '2026-11-06', [5876]),
  inv(241, '05877', '2026-11-06', [5877]),
  inv(255, '05988', '2026-11-25', [5988]),
  // Объединённый счёт на 28 заказов — в нём же лежат 5876, 5877 и 5988.
  inv(291, '05867–05965', '2026-11-26', [5876, 5877, 5988, 5909, 5944]),
]

const BANK: PayRefBankRow[] = [
  { invoice_id: 228, doc_no: '1007', op_date: '2026-11-17' },
  { invoice_id: 229, doc_no: '1008', op_date: '2026-11-17' },
  { invoice_id: 231, doc_no: '1010', op_date: '2026-11-17' },
  { invoice_id: 232, doc_no: '1011', op_date: '2026-11-17' },
  { invoice_id: 291, doc_no: '1037', op_date: '2026-11-27' },
]

describe('поле 5 УПД: платёжка из выписки', () => {
  it('одиночный счёт — своя платёжка (образцы 695–698)', () => {
    expect(updPaymentDocs(5858, INVOICES, BANK)).toEqual([{ no: '1007', date: '2026-11-17' }])
    expect(updPaymentDocs(5859, INVOICES, BANK)).toEqual([{ no: '1008', date: '2026-11-17' }])
    expect(updPaymentDocs(5861, INVOICES, BANK)).toEqual([{ no: '1010', date: '2026-11-17' }])
    expect(updPaymentDocs(5862, INVOICES, BANK)).toEqual([{ no: '1011', date: '2026-11-17' }])
  })

  it('заказы объединённого счёта — одна платёжка на всех (образцы 699–707)', () => {
    for (const orderId of [5876, 5877, 5909, 5944]) {
      expect(updPaymentDocs(orderId, INVOICES, BANK)).toEqual([{ no: '1037', date: '2026-11-27' }])
    }
  })

  it('оплаты нет — поле пустое, а не ошибка (образец 708: счёт 05988 не оплачен)', () => {
    expect(updPaymentDocs(5988, INVOICES, BANK.filter(r => r.invoice_id !== 291))).toEqual([])
  })

  it('платёжка клиента из кабинета в поле 5 не попадает: источник — только выписка', () => {
    // В выписке строки нет; то, что клиент приложил файл к счёту, поля не заполняет.
    expect(updPaymentDocs(5876, INVOICES, [])).toEqual([])
  })

  it('две платёжки по одному заказу — обе, по дате; дубль строки выписки сворачивается', () => {
    const rows: PayRefBankRow[] = [
      { invoice_id: 228, doc_no: '1040', op_date: '2026-11-30' },
      { invoice_id: 228, doc_no: '1007', op_date: '2026-11-17' },
      { invoice_id: 228, doc_no: '1007', op_date: '2026-11-17' },
    ]
    expect(updPaymentDocs(5858, INVOICES, rows)).toEqual([
      { no: '1007', date: '2026-11-17' }, { no: '1040', date: '2026-11-30' },
    ])
  })

  it('платёжка чужого заказа не подставляется', () => {
    expect(updPaymentDocs(5859, INVOICES, [{ invoice_id: 228, doc_no: '1007', op_date: '2026-11-17' }])).toEqual([])
  })

  it('строка выписки без номера или даты пропускается', () => {
    expect(updPaymentDocs(5858, INVOICES, [
      { invoice_id: 228, doc_no: null, op_date: '2026-11-17' },
      { invoice_id: 228, doc_no: '1007', op_date: null },
    ])).toEqual([])
  })
})

describe('основание [10]: счёт на оплату', () => {
  it('первичный счёт заказа, даже если он отменён сворачиванием (образец 699 → 05876)', () => {
    expect(updInvoiceRef(5876, INVOICES, '5183')).toEqual({ no: '05876', date: '2026-11-06', clientNo: '5183' })
  })

  it('заказ сразу в объединённом счёте — берётся он', () => {
    expect(updInvoiceRef(5909, INVOICES, null)).toEqual({ no: '05867–05965', date: '2026-11-26', clientNo: null })
  })

  it('счетов нет — основание остаётся договором', () => {
    expect(updInvoiceRef(9999, INVOICES, '1')).toBeNull()
  })

  it('строка основания собирается как у бухпрограммы (образец 695)', () => {
    expect(updBasisText({
      contract: 'Договор поставки № 1 от 14.08.2024',
      invoiceRef: { no: '05858', date: '2026-11-05', clientNo: '5038' },
    })).toBe('Договор поставки № 1 от 14.08.2024, Счет на оплату № 05858 (5038) от 05.11.2026')
  })

  it('номера заказа у клиента нет — скобок нет (образец 697)', () => {
    expect(updBasisText({
      contract: 'Договор поставки № 1 от 14.08.2024',
      invoiceRef: { no: '05861', date: '2026-11-05', clientNo: null },
    })).toBe('Договор поставки № 1 от 14.08.2024, Счет на оплату № 05861 от 05.11.2026')
  })

  it('без счёта — только договор', () => {
    expect(updBasisText({ contract: 'Договор поставки № 16 от 08.10.2024', invoiceRef: null }))
      .toBe('Договор поставки № 16 от 08.10.2024')
  })
})

describe('текст поля 5', () => {
  it('одна платёжка', () => {
    expect(updPaymentText({ paymentDocs: [{ no: '1037', date: '2026-11-27' }] })).toBe('№ 1037 от 27.11.2026')
  })
  it('две — через запятую', () => {
    expect(updPaymentText({ paymentDocs: [{ no: '1007', date: '2026-11-17' }, { no: '1040', date: '2026-11-30' }] }))
      .toBe('№ 1007 от 17.11.2026, № 1040 от 30.11.2026')
  })
  it('пусто — null, чтобы документ напечатал прочерки бланка', () => {
    expect(updPaymentText({ paymentDocs: [] })).toBeNull()
    expect(updPaymentText({})).toBeNull()
  })
})
