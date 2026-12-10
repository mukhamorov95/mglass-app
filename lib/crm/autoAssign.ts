import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { mskDay, mskDayStart } from '@/lib/amoActivity'
import { decide, shiftState, type Seller, type SellerState } from '@/lib/leadDistribution/rules'
import { loadInboxPeople } from '@/lib/crm/clientSignals'

// Новый клиент «Входящих» без ответственного → продавец на смене (решение владельца 08.12).
// Правило выбора — то же decide(), что у распределителя заявок amo: на смене, без перегруза, по очереди.
// Клиента с телефоном берём только после сверки с amo (крон crm-amo-link): если он там есть, ответственный
// оттуда. Пишем только нашу базу; в amoCRM ничего не уходит.

const NEW_WINDOW_DAYS = 3
const BATCH = 40

type Cand = { id: number; amo_checked_at: string | null; contact_channels: { kind: string }[] }
export type AssignResult = { candidates: number; assigned: { contactId: number; owner: string; rule: string }[]; deferred: string | null }

export async function runAutoAssign(sb: SupabaseClient, nowMs = Date.now(), persist = true): Promise<AssignResult> {
  const since = new Date(nowMs - NEW_WINDOW_DAYS * 86_400_000).toISOString()

  const { data: raw, error } = await sb.from('contacts')
    .select('id, amo_checked_at, contact_channels(kind)')
    .is('owner_user_id', null).gte('last_activity_at', since)
    .order('last_activity_at', { ascending: true }).limit(200)
  if (error) throw new Error(`Не прочитать клиентов: ${error.message}`)
  const ready = ((raw ?? []) as Cand[]).filter(c => !c.contact_channels.some(ch => ch.kind === 'phone') || c.amo_checked_at)
  if (ready.length === 0) return { candidates: 0, assigned: [], deferred: null }

  // Только те, кто сам написал или позвонил: исходящая рассылка без ответа — не новый клиент.
  const { data: ins, error: inErr } = await sb.from('activities').select('contact_id')
    .in('contact_id', ready.map(c => c.id)).eq('direction', 'in').gte('occurred_at', since)
  if (inErr) throw new Error(`Не прочитать входящие: ${inErr.message}`)
  const wrote = new Set((ins ?? []).map(r => Number(r.contact_id)))
  const queue = ready.filter(c => wrote.has(c.id)).slice(0, BATCH)
  if (queue.length === 0) return { candidates: 0, assigned: [], deferred: null }

  const { sellers, log, states } = await loadSellerQueue(sb, nowMs)

  const assigned: AssignResult['assigned'] = []
  for (const c of queue) {
    const d = decide({ known: null, sellers: states() })
    if (d.status !== 'decided') return { candidates: queue.length, assigned, deferred: d.reason }
    const owner = sellers.find(s => s.id === d.userId)!
    if (persist) {
      const { data: upd, error: wErr } = await sb.from('contacts')
        .update({ owner_user_id: owner.uuid, owner_source: 'auto', updated_at: new Date(nowMs).toISOString() })
        .eq('id', c.id).is('owner_user_id', null).select('id')
      if (wErr) throw new Error(`Не закрепить клиента ${c.id}: ${wErr.message}`)
      if (!upd?.length) continue // успели закрепить руками или amo-кроном
      const { error: lErr } = await sb.from('contact_assignments')
        .insert({ contact_id: c.id, owner_user_id: owner.uuid, rule: d.rule, reason: d.reason })
      if (lErr) throw new Error(`Не записать журнал: ${lErr.message}`)
    }
    log.push({ owner_user_id: owner.uuid, assigned_at: new Date(nowMs).toISOString() })
    assigned.push({ contactId: c.id, owner: owner.name, rule: d.rule })
  }
  return { candidates: queue.length, assigned, deferred: null }
}

export async function loadSellerQueue(sb: SupabaseClient, nowMs: number) {
  const nowSec = Math.floor(nowMs / 1000)
  const { data: sched, error: sErr } = await sb.from('manager_schedules')
    .select('amo_user_id, name, starts_on, work_from, work_to, work_days').eq('is_seller', true)
  if (sErr) throw new Error(`Не прочитать графики: ${sErr.message}`)
  const { data: users, error: uErr } = await sb.from('users').select('id, amo_user_id, active').not('amo_user_id', 'is', null)
  if (uErr) throw new Error(`Не прочитать сотрудников: ${uErr.message}`)
  const uuidByAmo = new Map(((users ?? []) as { id: string; amo_user_id: number; active: boolean | null }[])
    .filter(u => u.active !== false).map(u => [Number(u.amo_user_id), u.id]))
  const sellers: (Seller & { uuid: string })[] = (sched ?? [])
    .map(s => ({
      id: Number(s.amo_user_id), name: String(s.name), startsOn: s.starts_on, workFrom: s.work_from, workTo: s.work_to,
      workDays: (s.work_days ?? []).map(Number), uuid: uuidByAmo.get(Number(s.amo_user_id)) ?? '',
    }))
    .filter(s => s.uuid)
  if (sellers.length === 0) throw new Error('Нет продавцов с учёткой в приложении — распределять некому')

  // Загрузка — клиенты «Входящих», которые сейчас ждут ответа у продавца; очередь — сколько он получил сегодня.
  const people = await loadInboxPeople(sb, nowMs)
  const dayStart = new Date(mskDayStart(mskDay(nowSec)) * 1000).toISOString()
  const { data: today, error: tErr } = await sb.from('contact_assignments').select('owner_user_id, assigned_at').gte('assigned_at', dayStart)
  if (tErr) throw new Error(`Не прочитать журнал: ${tErr.message}`)
  const log = (today ?? []) as { owner_user_id: string; assigned_at: string }[]

    const states = (): SellerState[] => sellers.map(s => {
      const sh = shiftState(s, nowSec, nowSec) // «нет в amo с начала смены» здесь не проверяем: клиент не из amo
      const mineLog = log.filter(l => l.owner_user_id === s.uuid)
      const own = people.filter(p => p.owner === s.uuid)
      return {
        id: s.id, name: s.name, onShift: sh.onShift, offReason: sh.why,
        load: { waiting: own.filter(p => p.state === 'waiting').length, missed: own.filter(p => p.state === 'missed').length, untouched: 0 },
        todayCount: mineLog.length,
        lastAssignedAt: mineLog.length ? Math.max(...mineLog.map(l => Date.parse(l.assigned_at) / 1000)) : null,
      }
    })
  return { sellers, log, states, dayStart }
}
