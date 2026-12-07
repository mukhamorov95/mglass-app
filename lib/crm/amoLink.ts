// Э1, шаг B: клиент «Входящих» ↔ его сделки в amoCRM. amoCRM только читается (GET):
// по телефону находим контакт amo, его сделки, этап и ответственного. Пока менеджеры
// работают в amo, правда о сделке там; здесь — витрина рядом с перепиской.

export type AmoContactRaw = { id: number; name: string; responsible_user_id: number; _embedded?: { leads?: { id: number }[] } }
export type AmoLeadRaw = {
  id: number; name: string; price: number | null; responsible_user_id: number
  pipeline_id: number; status_id: number; created_at: number; updated_at: number; closed_at: number | null
}

export type AmoDeal = {
  id: number
  name: string
  price: number | null
  stage: string
  pipeline: string
  closed: boolean
  won: boolean
  responsibleAmoId: number
  responsible: string | null
  updatedAt: string
  url: string
}

// 142 — «Успешно реализовано», 143 — «Закрыто и не реализовано»: системные этапы amo во всех воронках.
const WON = 142
const LOST = 143

/** Сделки клиента: открытые сверху, внутри — по свежести. */
export function toDeals(
  leads: AmoLeadRaw[],
  stages: Map<string, { pipeline: string; stage: string }>,
  names: Map<number, string>,
  domain: string,
): AmoDeal[] {
  return leads
    .map(l => {
      const st = stages.get(`${l.pipeline_id}:${l.status_id}`)
      const closed = l.status_id === WON || l.status_id === LOST
      return {
        id: l.id,
        name: l.name,
        price: l.price ?? null,
        stage: st?.stage ?? (l.status_id === WON ? 'Успешно реализовано' : l.status_id === LOST ? 'Закрыто и не реализовано' : `этап ${l.status_id}`),
        pipeline: st?.pipeline ?? `воронка ${l.pipeline_id}`,
        closed,
        won: l.status_id === WON,
        responsibleAmoId: l.responsible_user_id,
        responsible: names.get(l.responsible_user_id) ?? null,
        updatedAt: new Date(l.updated_at * 1000).toISOString(),
        url: `https://${domain}/leads/detail/${l.id}`,
      }
    })
    .sort((a, b) => Number(a.closed) - Number(b.closed) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
}

/**
 * Кто ведёт клиента в amo: ответственный самой свежей открытой сделки, без открытых —
 * последней закрытой, без сделок — ответственный контакта. Так же amo показывает
 * «чей клиент» менеджеру.
 */
export function amoResponsible(deals: AmoDeal[], contactResponsible: number | null): number | null {
  return deals.find(d => !d.closed)?.responsibleAmoId ?? deals[0]?.responsibleAmoId ?? contactResponsible ?? null
}
