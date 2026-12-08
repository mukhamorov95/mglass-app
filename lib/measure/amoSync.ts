// Замеры из AmoCRM в приложение. Чистая часть: из событий смены этапа amo и уже
// записанных заявок решает, что создать, закрыть или отменить. Без базы и сети —
// проверяется тестами (__tests__/measureAmoSync.test.ts).
//
// Почему так. Менеджеры ведут сделки в amo и ставят там этап «Замер назначен»;
// заявку на замер в приложении руками никто не заводил — у замерщика 0 замеров,
// а в книге продаж за те же 30 дней 37 назначенных. Теперь этап в amo сам рождает
// заявку, «Замер проведён» её закрывает, отказ по сделке — отменяет.
//
// Правила:
//  · «Замер назначен» — новая заявка, если у сделки нет открытой (new/scheduled/issue).
//    Был проведённый замер по этой сделке — новая заявка повторная.
//  · «Замер проведён» или любой этап дальше (см. measureStageIds) — открытая заявка
//    закрывается как проведённая; открытой нет
//    (сделку двинули мимо «назначен» или до запуска синхронизации) — создаётся сразу
//    проведённой, чтобы замер попал в статистику.
//  · «Закрыто и не реализовано» — открытая заявка отменяется.
//  · Одно событие amo — одно действие: id события хранится в заявке, повторный
//    прогон того же окна ничего не меняет. Заявку, которую замерщик сам отметил
//    проведённой или отменённой, синхронизация не трогает и не дублирует.

import { normalizeStageName } from '@/lib/salesZones'

export const OPEN_STATUSES = new Set(['new', 'scheduled', 'issue'])
export const AMO_LOST = 143
export const AMO_WON = 142

export type LeadStatusValue = { lead_status?: { id: number; pipeline_id: number } }[]

export type AmoStatusEvent = {
  id: string
  entity_id: number
  created_at: number            // unix, сек
  value_after?: LeadStatusValue
}

export type ExistingRequest = {
  id: number
  amo_lead_id: number | null
  amo_event_id: string | null
  amo_done_event_id: string | null
  status: string
}

// done — этапы, на которых замер считается проведённым; measured — сам «Замер проведён»:
// только он создаёт проведённую заявку, если открытой не было (иначе любая сделка,
// ушедшая в КП без замера, родила бы замер).
export type StageIds = { pipelineId: number; assigned: Set<number>; done: Set<number>; measured: Set<number> }

export type CreateAction = {
  kind: 'create'
  leadId: number
  eventId: string | null        // «Замер назначен»
  doneEventId: string | null    // «Замер проведён» (создана сразу проведённой или закрыта в том же прогоне)
  assignedAt: number | null
  doneAt: number | null
  isRepeat: boolean
  repeatOf: number | null       // id прежней проведённой заявки, если она уже в базе
}
export type CloseAction = { kind: 'close'; requestId: number; leadId: number; doneEventId: string; doneAt: number }
export type CancelAction = { kind: 'cancel'; requestId: number; leadId: number; at: number }
export type Action = CreateAction | CloseAction | CancelAction

/** «Замер назначен» — по имени, как в SYSTEM.md. «Проведён» — любой этап воронки дальше
 * него по порядку amo, и «Успешно реализовано»: менеджеры часто переводят сделку сразу в
 * «Согласование после замера» или «КП отправлено», минуя «Замер проведён» (первый прогон
 * 08.12: 41 из 42 заявок за 30 дней остались открытыми). */
export function measureStageIds(pipeline: { id: number; _embedded?: { statuses?: { id: number; name: string; sort?: number }[] } }): StageIds {
  const assigned = new Set<number>(), done = new Set<number>(), measured = new Set<number>()
  const A = normalizeStageName('Замер назначен'), D = normalizeStageName('Замер проведён')
  const statuses = pipeline._embedded?.statuses ?? []
  const at = statuses.filter(s => normalizeStageName(s.name) === A)
  for (const s of at) assigned.add(s.id)
  if (at.length) {
    const edge = Math.max(...at.map(s => s.sort ?? 0))
    for (const s of statuses) if (s.id !== AMO_LOST && !assigned.has(s.id) && (s.id === AMO_WON || (s.sort ?? 0) > edge)) done.add(s.id)
  }
  for (const s of statuses) if (normalizeStageName(s.name) === D) { measured.add(s.id); done.add(s.id) }
  return { pipelineId: pipeline.id, assigned, done, measured }
}

type LeadReq = { ref: ExistingRequest | CreateAction; open: boolean; done: boolean }

export function planMeasureSync(events: AmoStatusEvent[], existing: ExistingRequest[], stages: StageIds): Action[] {
  const known = new Set<string>()
  const byLead = new Map<number, LeadReq[]>()
  for (const r of [...existing].sort((a, b) => a.id - b.id)) {
    if (r.amo_event_id) known.add(r.amo_event_id)
    if (r.amo_done_event_id) known.add(r.amo_done_event_id)
    if (r.amo_lead_id == null) continue
    const list = byLead.get(r.amo_lead_id) ?? []
    list.push({ ref: r, open: OPEN_STATUSES.has(r.status), done: r.status === 'done' })
    byLead.set(r.amo_lead_id, list)
  }

  const actions: Action[] = []
  const sorted = [...events].sort((a, b) => a.created_at - b.created_at || a.id.localeCompare(b.id))
  for (const e of sorted) {
    if (known.has(e.id)) continue
    const ls = e.value_after?.[0]?.lead_status
    if (!ls || ls.pipeline_id !== stages.pipelineId) continue
    const kind = stages.assigned.has(ls.id) ? 'assigned' : stages.done.has(ls.id) ? 'done' : ls.id === AMO_LOST ? 'lost' : null
    if (!kind) continue
    known.add(e.id)

    const list = byLead.get(e.entity_id) ?? []
    byLead.set(e.entity_id, list)
    const open = [...list].reverse().find(x => x.open)
    const lastDone = [...list].reverse().find(x => x.done)
    const repeatOf = lastDone && 'id' in lastDone.ref ? lastDone.ref.id : null

    if (kind === 'assigned') {
      if (open) continue
      const c: CreateAction = {
        kind: 'create', leadId: e.entity_id, eventId: e.id, doneEventId: null,
        assignedAt: e.created_at, doneAt: null, isRepeat: !!lastDone, repeatOf,
      }
      actions.push(c)
      list.push({ ref: c, open: true, done: false })
    } else if (kind === 'done') {
      if (open) {
        open.open = false
        open.done = true
        if ('kind' in open.ref) { open.ref.doneEventId = e.id; open.ref.doneAt = e.created_at }
        else actions.push({ kind: 'close', requestId: open.ref.id, leadId: e.entity_id, doneEventId: e.id, doneAt: e.created_at })
      } else if (!stages.measured.has(ls.id) || (list.length && list[list.length - 1].done)) {
        // Сделку двинули дальше без заявки — замера могло не быть. Или последнюю заявку
        // уже отметил проведённой сам замерщик — второй замер не рождаем.
        continue
      } else {
        const c: CreateAction = {
          kind: 'create', leadId: e.entity_id, eventId: null, doneEventId: e.id,
          assignedAt: null, doneAt: e.created_at, isRepeat: !!lastDone, repeatOf,
        }
        actions.push(c)
        list.push({ ref: c, open: false, done: true })
      }
    } else if (open) {
      open.open = false
      // Заявка из этого же прогона, по которой сделку тут же закрыли, — не создаём вовсе.
      if ('kind' in open.ref) {
        const i = actions.indexOf(open.ref)
        if (i >= 0) actions.splice(i, 1)
        list.splice(list.indexOf(open), 1)
      } else actions.push({ kind: 'cancel', requestId: open.ref.id, leadId: e.entity_id, at: e.created_at })
    }
  }
  return actions
}

// ── Поля заявки из сделки amo ────────────────────────────────────────────────

export type AmoFieldList = { field_name?: string; field_code?: string; values?: { value?: unknown }[] }[] | null | undefined

export function fieldByName(list: AmoFieldList, re: RegExp): string | null {
  for (const f of list ?? []) {
    if (!f.field_name || !re.test(f.field_name)) continue
    const v = (f.values ?? []).map(x => (x.value == null ? '' : String(x.value).trim())).filter(Boolean).join(', ')
    if (v) return v
  }
  return null
}

export function phoneOf(list: AmoFieldList): string | null {
  const f = (list ?? []).find(x => x.field_code === 'PHONE')
  const v = f?.values?.map(x => String(x.value ?? '').trim()).find(Boolean)
  return v || null
}

// Адрес у сделки или контакта — поле, в названии которого «адрес» (не «эл. адрес»/почта).
export const ADDRESS_FIELD = /^(?!.*(почт|mail|эл\.)).*адрес/i
