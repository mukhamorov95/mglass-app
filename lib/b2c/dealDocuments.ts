// Статусы меню «Документы» сделки: КП → Договор → Счёт → Акт. Чистая функция —
// одна для карточки сделки и короткой версии во «Входящих». Ничего не считает
// заново: суммы берутся из сохранённых КП, договоров, счетов и оплат.

export type DocKp = { id: number; number: string; total: number; status: string; created_at: string }
export type DocContract = DocKp & { kp_id: number | null }
export type DocInvoice = { id: number; amount: number; state: 'issued' | 'paid' | 'cancelled'; paid: number; due_at: string | null }
export type DocMoney = { value: number; paid: number; remaining: number } | null

export type StepState = 'none' | 'todo' | 'progress' | 'done'
export type DocStep = {
  key: 'kp' | 'contract' | 'invoice' | 'act'
  title: string
  state: StepState
  status: string        // словами: «КП №123 · 120 000 ₽ · Отправлен»
  hint?: string         // что делать дальше
}

const KP_STATUS: Record<string, string> = { draft: 'черновик', final: 'готово', sent: 'отправлено', signed: 'подписано', cancelled: 'отменено' }
const fmt = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`
const day = (s: string) => new Date(s).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' })

// Статусы четырёх шагов — чистая функция (её же использует короткая версия во «Входящих»).
export function documentSteps(input: {
  kps: DocKp[]; contracts: DocContract[]; invoices: DocInvoice[]; money: DocMoney; won: boolean
}): DocStep[] {
  const { kps, contracts, invoices, money, won } = input
  const kp = kps[0] ?? null
  const contract = contracts[0] ?? null
  const live = invoices.filter(i => i.state !== 'cancelled')
  const today = new Date().toISOString().slice(0, 10)
  const overdue = live.filter(i => i.state === 'issued' && i.due_at && i.due_at < today).length

  const kpStep: DocStep = kp
    ? { key: 'kp', title: 'КП', state: 'done', status: `№${kp.number} · ${fmt(Number(kp.total) || 0)} · ${KP_STATUS[kp.status] ?? kp.status}` }
    : { key: 'kp', title: 'КП', state: 'todo', status: 'ещё нет', hint: 'Соберите КП из расчётов сделки' }

  const contractStep: DocStep = contract
    ? { key: 'contract', title: 'Договор', state: 'done', status: `№${contract.number} от ${day(contract.created_at)} · ${fmt(Number(contract.total) || 0)}` }
    : kp
      ? { key: 'contract', title: 'Договор', state: 'todo', status: 'ещё нет', hint: `Сделайте из КП №${kp.number} — сумма и спецификация подставятся` }
      : { key: 'contract', title: 'Договор', state: 'none', status: 'после КП' }

  let invoiceStep: DocStep
  const value = money?.value ?? 0
  if (value > 0 && (money?.remaining ?? 0) <= 0 && (money?.paid ?? 0) > 0) {
    invoiceStep = { key: 'invoice', title: 'Счёт', state: 'done', status: `оплачено ${fmt(money!.paid)}` }
  } else if ((money?.paid ?? 0) > 0) {
    invoiceStep = { key: 'invoice', title: 'Счёт', state: 'progress', status: `оплачено ${fmt(money!.paid)}${value > 0 ? ` из ${fmt(value)}` : ''}`, hint: value > 0 ? `Остаток ${fmt(money!.remaining)}` : undefined }
  } else if (live.length > 0 && live.every(i => i.state === 'paid')) {
    invoiceStep = { key: 'invoice', title: 'Счёт', state: 'done', status: `оплачен${live.length > 1 ? `о ${live.length}` : ''}` }
  } else if (live.length > 0) {
    const sum = live.reduce((s, i) => s + (Number(i.amount) || 0), 0)
    invoiceStep = { key: 'invoice', title: 'Счёт', state: 'progress', status: `выставлен${live.length > 1 ? `о ${live.length}` : ''} на ${fmt(sum)}`, hint: overdue ? `Просрочено: ${overdue}` : 'Ждём оплату' }
  } else if (contract) {
    invoiceStep = { key: 'invoice', title: 'Счёт', state: 'todo', status: 'не выставлен', hint: 'Распечатайте счёт по договору и выставьте предоплату' }
  } else {
    invoiceStep = { key: 'invoice', title: 'Счёт', state: 'none', status: 'после договора' }
  }

  const actStep: DocStep = !contract
    ? { key: 'act', title: 'Акт', state: 'none', status: 'после договора' }
    : won
      ? { key: 'act', title: 'Акт', state: 'todo', status: 'можно подписывать', hint: 'Распечатайте акт и подпишите с клиентом' }
      : { key: 'act', title: 'Акт', state: 'none', status: 'после монтажа' }

  return [kpStep, contractStep, invoiceStep, actStep]
}

// Ссылка «Сделать договор» из карточки: КП сделки и клиент подставятся на /contracts.
export function newContractHref(dealId: number, kpId: number, client?: { name?: string | null; phone?: string | null }) {
  const q = new URLSearchParams({ deal: String(dealId), kp: String(kpId) })
  if (client?.name) q.set('fio', client.name)
  if (client?.phone) q.set('phone', client.phone)
  return `/contracts?${q.toString()}`
}
