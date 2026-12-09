// Б4: платёжка клиента как данные. Клиент вписывает в кабинете номер, дату и сумму
// платёжного поручения рядом с файлом — это ЗАЯВЛЕНИЕ, а не факт оплаты.
//
// Факт ставит только выписка банка (см. lib/b2b/updPaymentRefs.ts). Поэтому состояние
// заявления выводится из выписки, а не хранится флагом: флаг разошёлся бы с данными в тот
// день, когда строку выписки отвязали или перепровели.

export type PaymentClaim = {
  no: string | null
  date: string | null
  amount: number | string | null
  at?: string | null
  by?: string | null
  hasFile?: boolean
}

export type ClaimBankRow = { doc_no: string | null; op_date: string | null; amount?: number | string | null }

export type ClaimState =
  | 'none'       // клиент ничего не приложил и не вписал
  | 'file'       // есть только файл, реквизитов нет
  | 'claimed'    // реквизиты есть, в выписке такой платёжки пока нет
  | 'confirmed'  // та же платёжка пришла в выписке по этому счёту
  | 'other'      // деньги по счёту есть, но другой платёжкой — повод спросить клиента

/** «№ 0001007», «1007 ', '№1007» — один и тот же документ. Банк и клиент пишут по-разному. */
export const normDocNo = (v: string | null | undefined): string =>
  String(v ?? '').replace(/[№#\s ]/g, '').replace(/^0+(?=\d)/, '').toLowerCase()

const num = (v: number | string | null | undefined): number | null => {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

export const hasClaim = (c: PaymentClaim | null | undefined): boolean =>
  !!(c && (String(c.no ?? '').trim() || c.date || num(c.amount) != null))

export type ClaimView = {
  state: ClaimState
  no: string | null
  date: string | null
  amount: number | null
  /** Строка выписки, которой заявление подтвердилось. */
  bank: { no: string; date: string | null } | null
}

/**
 * Состояние заявления по строкам выписки, уже отнесённым к этому счёту.
 * Сравнение — по номеру документа: сумма у частичной оплаты законно меньше заявленной,
 * а дата в банке — день проводки, не день поручения, поэтому ни то ни другое не судит.
 */
export function claimView(claim: PaymentClaim | null | undefined, bankRows: ClaimBankRow[]): ClaimView {
  const no = String(claim?.no ?? '').trim() || null
  const date = claim?.date ?? null
  const amount = num(claim?.amount)
  if (!hasClaim(claim)) return { state: claim?.hasFile ? 'file' : 'none', no, date, amount, bank: null }

  const target = normDocNo(no)
  if (target) {
    const hit = bankRows.find(r => normDocNo(r.doc_no) === target)
    if (hit) return { state: 'confirmed', no, date, amount, bank: { no: String(hit.doc_no ?? '').trim(), date: hit.op_date ?? null } }
  }
  const any = bankRows.find(r => String(r.doc_no ?? '').trim() !== '')
  if (any) return { state: 'other', no, date, amount, bank: { no: String(any.doc_no ?? '').trim(), date: any.op_date ?? null } }
  return { state: 'claimed', no, date, amount, bank: null }
}

const d = (v: string | null) => (v ? `${v.slice(8, 10)}.${v.slice(5, 7)}.${v.slice(0, 4)}` : null)
const rub = (v: number | null) => (v == null ? null : `${Math.round(v).toLocaleString('ru-RU')} ₽`)

/** Подпись для экрана: что именно утверждает строка. Без «оплачено» — это говорит не она. */
export function claimLabel(v: ClaimView): string | null {
  if (v.state === 'none') return null
  if (v.state === 'file') return 'платёжка приложена файлом, реквизиты не указаны'
  const head = ['платёжка', v.no ? `№ ${v.no}` : null, d(v.date) ? `от ${d(v.date)}` : null, rub(v.amount)]
    .filter(Boolean).join(' ')
  if (v.state === 'confirmed') return `${head} — подтверждена выпиской`
  if (v.state === 'other') return `${head} — в выписке по счёту другой документ${v.bank?.no ? ` (№ ${v.bank.no})` : ''}`
  return `${head} — со слов клиента, в выписке ещё нет`
}

export const claimTone = (v: ClaimView): 'ok' | 'warn' | 'muted' =>
  v.state === 'confirmed' ? 'ok' : v.state === 'other' ? 'warn' : 'muted'

/** Проверка ввода клиента. Возвращает ошибку текстом или null. */
export function validateClaim(input: { no?: unknown; date?: unknown; amount?: unknown }, today: string): string | null {
  const no = String(input.no ?? '').trim()
  const date = String(input.date ?? '').trim()
  const amountRaw = String(input.amount ?? '').trim()
  if (no && no.length > 20) return 'Номер платёжки — не длиннее 20 знаков'
  if (no && !/^[0-9A-Za-zА-Яа-я№\-/ ]+$/.test(no)) return 'В номере платёжки только цифры, буквы и дефис'
  if (date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Дата платёжки — в формате ДД.ММ.ГГГГ'
    if (date > today) return 'Дата платёжки не может быть в будущем'
    if (date < '2020-01-01') return 'Дата платёжки слишком старая'
  }
  if (amountRaw) {
    const v = Number(amountRaw.replace(/[\s ₽]/g, '').replace(',', '.'))
    if (!Number.isFinite(v) || v <= 0) return 'Сумма платёжки — число больше нуля'
    if (v > 1e9) return 'Сумма платёжки слишком большая'
  }
  return null
}

export const parseClaimAmount = (v: unknown): number | null => {
  const s = String(v ?? '').replace(/[\s ₽]/g, '').replace(',', '.')
  if (!s) return null
  const n = Number(s)
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null
}
