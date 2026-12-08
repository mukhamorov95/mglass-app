import 'server-only'
import { amoGet, amoGetAll, getDomain, getPipelines } from '@/lib/amocrm'
import { getAmoUserNames } from '@/lib/amoPeople'
import { amoResponsible, toDeals, type AmoContactRaw, type AmoDeal, type AmoLeadRaw } from '@/lib/crm/amoLink'

// Чтение клиента из amoCRM (только GET). Чистая логика — в lib/crm/amoLink.ts.

/** Контакты amo по номеру. Совпадение — точное по последним 10 цифрам: поиск amo ищет и подстроку. */
export async function findAmoContacts(phoneKey: string): Promise<AmoContactRaw[]> {
  const d = await amoGet<{ _embedded?: { contacts?: (AmoContactRaw & { custom_fields_values?: { field_code?: string; values?: { value?: string }[] }[] | null })[] } }>(
    '/contacts', { query: phoneKey, with: 'leads' },
  )
  return (d?._embedded?.contacts ?? []).filter(c =>
    (c.custom_fields_values ?? []).some(f => f.field_code === 'PHONE' && (f.values ?? []).some(v => String(v.value ?? '').replace(/\D/g, '').slice(-10) === phoneKey)),
  )
}

type WithFields = AmoContactRaw & { custom_fields_values?: { field_code?: string; values?: { value?: string }[] }[] | null }
/** Первая почта из поля EMAIL контактов amo — для «Написать на почту» во «Входящих». */
function contactEmail(contacts: AmoContactRaw[]): string | null {
  for (const c of contacts as WithFields[]) for (const f of c.custom_fields_values ?? []) {
    if (f.field_code !== 'EMAIL') continue
    const v = (f.values ?? []).map(x => String(x.value ?? '').trim()).find(x => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x))
    if (v) return v
  }
  return null
}

/** Сделки и ответственный клиента в amo по его телефонам. Пусто — номера в amo нет. */
export async function amoDealsByPhones(phoneKeys: string[]): Promise<{ amoContactId: number | null; amoContactName: string | null; amoEmail: string | null; deals: AmoDeal[]; responsibleAmoId: number | null }> {
  const contacts: AmoContactRaw[] = []
  for (const k of [...new Set(phoneKeys)].slice(0, 3)) contacts.push(...await findAmoContacts(k))
  if (contacts.length === 0) return { amoContactId: null, amoContactName: null, amoEmail: null, deals: [], responsibleAmoId: null }

  const leadIds = [...new Set(contacts.flatMap(c => (c._embedded?.leads ?? []).map(l => l.id)))].slice(0, 50)
  const [leads, pipelines, users] = await Promise.all([
    leadIds.length ? amoGetAll<AmoLeadRaw>('/leads', { 'filter[id][]': leadIds.map(String) }, 'leads') : Promise.resolve([]),
    getPipelines(),
    getAmoUserNames(),
  ])
  const stages = new Map<string, { pipeline: string; stage: string }>()
  for (const p of pipelines) for (const s of p._embedded.statuses) stages.set(`${p.id}:${s.id}`, { pipeline: p.name, stage: s.name })
  const names = new Map(users.map(u => [u.id, u.name]))
  const deals = toDeals(leads, stages, names, getDomain())
  return { amoContactId: contacts[0].id, amoContactName: contacts[0].name ?? null, amoEmail: contactEmail(contacts), deals, responsibleAmoId: amoResponsible(deals, contacts[0].responsible_user_id) }
}
