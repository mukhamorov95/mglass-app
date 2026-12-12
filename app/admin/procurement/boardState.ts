export const STATUS_KEYS = ['invoice_received', 'sent_to_payment', 'paid_ready', 'in_transit', 'picked_up', 'closed'] as const
export type ProcurementStatus = typeof STATUS_KEYS[number]

export function procurementColumn(raw: string): ProcurementStatus {
  const match = STATUS_KEYS.find(status => status === raw)
  if (match) return match
  switch (raw) {
    // Paid by itself does not say whether the supplier has prepared the order.
    case 'paid':
    case 'waiting_payment':
    case 'partially_paid':
      return 'sent_to_payment'
    default:
      return 'invoice_received'
  }
}

export function procurementNextStatus(status: ProcurementStatus): ProcurementStatus | null {
  switch (status) {
    case 'invoice_received': return 'sent_to_payment'
    case 'sent_to_payment': return 'paid_ready'
    case 'paid_ready':
    case 'in_transit': return 'picked_up'
    case 'picked_up': return 'closed'
    case 'closed': return null
  }
}

// The ledger replaces, rather than adds to, the legacy payment snapshot.
export function procurementPaidTotal(
  snapshot: number | null,
  history: readonly { amount: number }[],
): number | null {
  if (history.length) {
    let places = 0
    for (const payment of history) {
      const amount = Number(payment.amount)
      if (!Number.isFinite(amount)) return snapshot
      places += Math.round(amount * 100)
    }
    return places / 100
  }
  return snapshot
}

export function procurementPayment(amount: number | null, paid: number | null) {
  if (amount === null || amount <= 0) return { state: 'unknown-amount', debt: null } as const
  if (paid === null) return { state: 'unknown-payment', debt: null } as const
  const billCents = Math.round(amount * 100)
  const paidCents = Math.round(paid * 100)
  const debt = Math.max(billCents - Math.max(paidCents, 0), 0) / 100
  return { state: paidCents <= 0 ? 'unpaid' : debt > 0 ? 'partial' : 'paid', debt } as const
}
