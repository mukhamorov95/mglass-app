import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { extractPhone, phoneKey } from '@/lib/b2c/phoneKey'

// Документы розницы одним списком (CRM, владелец 08.12): сметы (расчёты калькулятора и сметы
// сметчика), КП, договоры, счета и акты. Ничего не пересчитывается — суммы те, что сохранены.
// Счёт и акт по договору — печатные формы договора (/contracts/[id]/print?doc=…), отдельной
// таблицы у них нет; розничные счета из «Денег» сделки — deal_invoices.
// Чей документ: КП и договор — manager_id, расчёт — created_by, смета — requested_by,
// счёт сделки — created_by. Service-role: права проверяет вызывающий.

export type DocKind = 'smeta' | 'kp' | 'contract' | 'invoice'
export type DocLink = { label: string; href: string }
export type DocRow = {
  key: string
  kind: DocKind
  title: string            // «КП №123», «Расчёт: душевая»
  client: string | null
  phone: string | null     // 10 цифр — для сверки со сделкой
  amount: number | null
  status: string | null
  ownerId: string | null
  owner: string | null
  at: string
  amoLeadId: number | null
  dealId: number | null
  contractId: number | null
  links: DocLink[]
}

const LIMIT = 1000
const CALC_STATUS: Record<string, string> = { draft: 'черновик', sent: 'отправлен', approved: 'согласован', rejected: 'отказ' }
const KP_STATUS: Record<string, string> = { draft: 'черновик', final: 'готово', sent: 'отправлено', signed: 'подписано', cancelled: 'отменено' }
const CONTRACT_STATUS: Record<string, string> = { draft: 'черновик', final: 'готов', sent: 'отправлен', signed: 'подписан', cancelled: 'отменён' }
const INVOICE_STATUS: Record<string, string> = { issued: 'выставлен', paid: 'оплачен', cancelled: 'отменён' }
const ESTIMATE_STATUS: Record<string, string> = { requested: 'ждёт сметчика', done: 'готова', estimated: 'готова', cancelled: 'отменена' }
const PRODUCT: Record<string, string> = { mirror: 'зеркало', shower: 'душевая', shower_standard: 'душевая', shower_budget: 'душевая', loft: 'лофт', railing: 'ограждение', partition: 'перегородка', quick: 'быстрый расчёт' }

const num = (v: unknown) => (v == null || v === '' ? null : Number(v) || null)
const amo = (v: unknown) => (v == null || v === '' ? null : Number(String(v).replace(/\D/g, '')) || null)
const dealHref = (id: number) => `/crm/deal/${id}#docs`

type Calc = { id: number; created_at: string; created_by: string | null; product_type: string | null; final_price: number | null; status: string | null; client_name: string | null; client_phone: string | null; amo_lead_id: unknown; deal_id: number | null; order_number: string | null }
type Est = { id: number; deal_id: number | null; status: string | null; requested_by: string | null; requested_by_name: string | null; price_target: number | null; created_at: string; kp_id: number | null }
type Kp = { id: number; number: string | null; client_name: string | null; client_phone: string | null; total: number | null; status: string | null; manager_id: string | null; manager_name: string | null; created_at: string; deal_id: number | null; amo_lead_id: unknown }
type Contract = { id: number; number: string | null; customer: Record<string, unknown> | null; total: number | null; status: string | null; manager_id: string | null; manager_name: string | null; created_at: string; deal_id: number | null; kp_id: number | null }
type DealInv = { id: number; deal_id: number | null; contract_id: number | null; number: string | null; amount: number | null; status: string | null; created_by: string | null; created_by_name: string | null; created_at: string }

/** Все документы (или только владельца ownerId), свежие сверху. errors — что не загрузилось. */
export async function loadDocuments(svc: SupabaseClient, ownerId: string | null): Promise<{ rows: DocRow[]; errors: string[] }> {
  const calcQ = svc.from('calculations').select('id, created_at, created_by, product_type, final_price, status, client_name, client_phone, amo_lead_id, deal_id, order_number')
    .is('archived_at', null).is('parent_calc_id', null)
  const estQ = svc.from('deal_estimates').select('id, deal_id, status, requested_by, requested_by_name, price_target, created_at, kp_id')
  const kpQ = svc.from('commercial_proposals').select('id, number, client_name, client_phone, total, status, manager_id, manager_name, created_at, deal_id, amo_lead_id')
  const conQ = svc.from('contracts').select('id, number, customer, total, status, manager_id, manager_name, created_at, deal_id, kp_id')
  const invQ = svc.from('deal_invoices').select('id, deal_id, contract_id, number, amount, status, created_by, created_by_name, created_at')
  const [calcs, ests, kps, contracts, invs, users] = await Promise.all([
    (ownerId ? calcQ.eq('created_by', ownerId) : calcQ).order('created_at', { ascending: false }).limit(LIMIT),
    (ownerId ? estQ.eq('requested_by', ownerId) : estQ).order('created_at', { ascending: false }).limit(LIMIT),
    (ownerId ? kpQ.eq('manager_id', ownerId) : kpQ).order('created_at', { ascending: false }).limit(LIMIT),
    (ownerId ? conQ.eq('manager_id', ownerId) : conQ).order('created_at', { ascending: false }).limit(LIMIT),
    (ownerId ? invQ.eq('created_by', ownerId) : invQ).order('created_at', { ascending: false }).limit(LIMIT),
    svc.from('users').select('id, name'),
  ])
  const errors: string[] = []
  const take = <T,>(r: { data: unknown; error: { message: string } | null }, what: string): T[] => {
    if (r.error) { errors.push(`${what}: ${r.error.message}`); return [] }
    return (r.data ?? []) as T[]
  }
  const names = new Map(take<{ id: string; name: string | null }>(users, 'сотрудники').map(u => [u.id, u.name]))
  const kpList = take<Kp>(kps, 'КП')
  const kpById = new Map(kpList.map(k => [k.id, k]))
  const rows: DocRow[] = []

  for (const c of take<Calc>(calcs, 'расчёты')) {
    rows.push({
      key: `calc-${c.id}`, kind: 'smeta',
      title: `Расчёт${c.product_type ? `: ${PRODUCT[c.product_type] ?? c.product_type}` : ''}${c.order_number ? ` · заказ ${c.order_number}` : ''}`,
      client: c.client_name, phone: phoneKey(c.client_phone), amount: num(c.final_price),
      status: c.status ? CALC_STATUS[c.status] ?? c.status : null,
      ownerId: c.created_by, owner: c.created_by ? names.get(c.created_by) ?? null : null, at: c.created_at,
      amoLeadId: amo(c.amo_lead_id), dealId: c.deal_id, contractId: null,
      links: [{ label: 'Открыть', href: `/calculations/${c.id}` }],
    })
  }
  for (const e of take<Est>(ests, 'сметы')) {
    rows.push({
      key: `est-${e.id}`, kind: 'smeta', title: 'Смета сметчика',
      client: null, phone: null, amount: num(e.price_target),
      status: e.status ? ESTIMATE_STATUS[e.status] ?? e.status : null,
      ownerId: e.requested_by, owner: e.requested_by_name ?? (e.requested_by ? names.get(e.requested_by) ?? null : null), at: e.created_at,
      amoLeadId: null, dealId: e.deal_id, contractId: null,
      links: e.deal_id ? [{ label: 'В сделке', href: dealHref(e.deal_id) }] : [],
    })
  }
  for (const k of kpList) {
    rows.push({
      key: `kp-${k.id}`, kind: 'kp', title: `КП №${k.number ?? k.id}`,
      client: k.client_name, phone: phoneKey(k.client_phone), amount: num(k.total),
      status: k.status ? KP_STATUS[k.status] ?? k.status : null,
      ownerId: k.manager_id, owner: k.manager_name ?? (k.manager_id ? names.get(k.manager_id) ?? null : null), at: k.created_at,
      amoLeadId: amo(k.amo_lead_id), dealId: k.deal_id, contractId: null,
      links: [{ label: 'Открыть', href: `/kp/${k.id}/print` }, { label: 'Изменить', href: `/kp?edit=${k.id}` }],
    })
  }
  for (const c of take<Contract>(contracts, 'договоры')) {
    const cu = c.customer ?? {}
    const kp = c.kp_id ? kpById.get(c.kp_id) : undefined
    rows.push({
      key: `contract-${c.id}`, kind: 'contract', title: `Договор №${c.number ?? c.id}`,
      client: String(cu.fio ?? cu.name ?? '') || kp?.client_name || null,
      phone: extractPhone(cu) ?? phoneKey(kp?.client_phone), amount: num(c.total),
      status: c.status ? CONTRACT_STATUS[c.status] ?? c.status : null,
      ownerId: c.manager_id, owner: c.manager_name ?? (c.manager_id ? names.get(c.manager_id) ?? null : null), at: c.created_at,
      amoLeadId: amo(kp?.amo_lead_id), dealId: c.deal_id, contractId: c.id,
      links: [
        { label: 'Договор', href: `/contracts/${c.id}/print` },
        { label: 'Счёт', href: `/contracts/${c.id}/print?doc=invoice` },
        { label: 'Акт', href: `/contracts/${c.id}/print?doc=act` },
      ],
    })
  }
  for (const i of take<DealInv>(invs, 'счета')) {
    rows.push({
      key: `inv-${i.id}`, kind: 'invoice', title: `Счёт №${i.number ?? i.id}`,
      client: null, phone: null, amount: num(i.amount),
      status: i.status ? INVOICE_STATUS[i.status] ?? i.status : null,
      ownerId: i.created_by, owner: i.created_by_name ?? (i.created_by ? names.get(i.created_by) ?? null : null), at: i.created_at,
      amoLeadId: null, dealId: i.deal_id, contractId: i.contract_id,
      links: [
        ...(i.contract_id ? [{ label: 'Печать', href: `/contracts/${i.contract_id}/print?doc=invoice` }] : []),
        ...(i.deal_id ? [{ label: 'В сделке', href: dealHref(i.deal_id) }] : []),
      ],
    })
  }
  rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  return { rows, errors }
}

/** Документы одной сделки amo: по номеру сделки amo, иначе по телефону клиента. */
export function docsOfAmoLead(rows: DocRow[], leadId: number, phones: string[]): DocRow[] {
  const keys = new Set(phones.map(p => phoneKey(p)).filter((x): x is string => !!x))
  return rows.filter(r => r.amoLeadId === leadId || (r.phone != null && keys.has(r.phone)))
}

// Вкладки списка. Счёт и акт по договору — формы договора, поэтому договор показывается
// и во «Счетах», и в «Актах» — со своей ссылкой на нужную форму.
export const DOC_TABS = [
  { id: 'all', label: 'Все' },
  { id: 'smeta', label: 'Сметы' },
  { id: 'kp', label: 'КП' },
  { id: 'invoice', label: 'Счета' },
  { id: 'contract', label: 'Договоры' },
  { id: 'act', label: 'Акты' },
] as const
export type DocTab = (typeof DOC_TABS)[number]['id']

export function rowsForTab(rows: DocRow[], tab: DocTab): DocRow[] {
  switch (tab) {
    case 'all': return rows
    case 'smeta': case 'kp': case 'contract': return rows.filter(r => r.kind === tab)
    case 'invoice': return rows.flatMap(r => r.kind === 'invoice' ? [r]
      : r.kind === 'contract' && !rows.some(x => x.kind === 'invoice' && x.contractId === r.contractId)
        ? [{ ...r, key: `${r.key}-inv`, title: `Счёт по ${r.title.replace('Договор', 'договору')}`, links: r.links.filter(l => l.label === 'Счёт').map(l => ({ ...l, label: 'Печать' })) }]
        : [])
    case 'act': return rows.filter(r => r.kind === 'contract')
      .map(r => ({ ...r, key: `${r.key}-act`, title: `Акт по ${r.title.replace('Договор', 'договору')}`, links: r.links.filter(l => l.label === 'Акт').map(l => ({ ...l, label: 'Печать' })) }))
  }
}

export const KIND_RU: Record<DocKind, string> = { smeta: 'Смета', kp: 'КП', contract: 'Договор', invoice: 'Счёт' }
