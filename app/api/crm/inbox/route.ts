import { NextResponse } from 'next/server'
import { requireCrmActor } from '@/lib/crm/crmActor'
import { createServiceClient } from '@/lib/supabase-service'
import { inboxState, type InboxState } from '@/lib/crm/responseTimer'

// «Входящие» Э1: клиенты с последним событием за 14 дней, свежие сверху; старше — ?archive=1.
// Пилот на владельце (концепция 07.12): клиенты ещё не закреплены за менеджерами,
// поэтому список целиком видит только владелец; менеджерам он откроется вместе
// с закреплением и проверкой доступа к сделке.

export type InboxRow = {
  contact_id: number
  name: string | null
  last_activity_at: string
  last_reply_at: string | null
  waiting_since: string | null
  last_in_at: string | null
  missed_only: boolean | null
  owner_user_id: string | null
  owner_name: string | null
  state: InboxState
  // Писал раньше и получил ответ мимо приложения: не «новый», таймер — от последней серии.
  has_history: boolean
  last_kind: string | null
  last_channel: string | null
  last_direction: 'in' | 'out' | null
  last_author_kind: string | null
  last_text: string | null
  last_meta: Record<string, unknown> | null
  channels: { kind: string; value: string; label: string | null }[]
  // Сайт, с которого клиент написал по кнопке мессенджера (contacts.source_site).
  source_site?: string | null
}

// Новое обращение — серия сообщений клиента без перерыва дольше BURST_GAP. Если клиент писал в мае,
// ответ ушёл мимо приложения (телефон, личный мессенджер), а в ноябре написал снова, таймер идёт
// с ноября, а не с мая (владелец 08.12: «146 раб. дн, хотя написала 27 ноября»).
const BURST_GAP_MS = 2 * 86_400_000
// Во «Входящих» — клиенты с событием за ACTIVE_DAYS; старше — в «Архиве» (до ARCHIVE_DAYS).
const ACTIVE_DAYS = 14
const ARCHIVE_DAYS = 90

type Raw = Omit<InboxRow, 'state' | 'has_history'>

async function lastBurst(sb: ReturnType<typeof createServiceClient>, rows: Raw[]): Promise<Map<number, string>> {
  const long = rows.filter(r => r.waiting_since && r.last_in_at && Date.parse(r.last_in_at) - Date.parse(r.waiting_since) > BURST_GAP_MS)
  const out = new Map<number, string>()
  if (!long.length) return out
  const by = new Map<number, string[]>()
  // Пачками по 25 клиентов (сервер отдаёт не больше 1000 строк за запрос): длинный список id не влезает в адрес запроса, а лимит строк режет хвост.
  for (let i = 0; i < long.length; i += 25) {
    const part = long.slice(i, i + 25)
    const { data, error } = await sb.from('activities').select('contact_id, occurred_at, kind, meta')
      .in('contact_id', part.map(r => r.contact_id)).eq('direction', 'in')
      .gte('occurred_at', part.reduce((m, r) => r.waiting_since! < m ? r.waiting_since! : m, part[0].waiting_since!))
      .order('occurred_at', { ascending: false }).limit(1000)
    if (error) throw new Error(error.message)
    for (const a of (data ?? []) as { contact_id: number; occurred_at: string; kind: string; meta: Record<string, unknown> | null }[]) {
      if (a.kind === 'call' && Number(a.meta?.talk_sec ?? 0) > 0) continue
      const list = by.get(a.contact_id) ?? []
      list.push(a.occurred_at)
      by.set(a.contact_id, list)
    }
  }
  for (const r of long) {
    const times = (by.get(r.contact_id) ?? []).filter(t => t >= r.waiting_since!)
    if (!times.length) continue
    let start = times[0]
    for (let i = 1; i < times.length; i++) {
      if (Date.parse(start) - Date.parse(times[i]) > BURST_GAP_MS) break
      start = times[i]
    }
    if (start !== r.waiting_since) out.set(r.contact_id, start)
  }
  return out
}

export async function GET(req: Request) {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) return actor

  const archive = new URL(req.url).searchParams.get('archive') === '1'
  const days = archive ? ARCHIVE_DAYS : ACTIVE_DAYS
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const activeFrom = Date.now() - ACTIVE_DAYS * 86_400_000

  const sb = createServiceClient()
  const { data, error } = await sb.rpc('crm_inbox', { p_since: since, p_limit: archive ? 1500 : 400 })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  let raw = ((data ?? []) as Raw[]).filter(r => actor.seeAll || r.owner_user_id === actor.userId)
  if (archive) raw = raw.filter(r => Date.parse(r.last_activity_at) < activeFrom)
  let burst: Map<number, string>
  try { burst = await lastBurst(sb, raw) } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }) }

  // Источник-сайт: отдельным запросом, чтобы не трогать функцию crm_inbox. Пачками по 200 id.
  const site = new Map<number, string>()
  const ids = raw.map(r => r.contact_id)
  for (let i = 0; i < ids.length; i += 200) {
    const { data: s } = await sb.from('contacts').select('id, source_site').in('id', ids.slice(i, i + 200)).not('source_site', 'is', null)
    for (const c of (s ?? []) as { id: number; source_site: string }[]) site.set(c.id, c.source_site)
  }

  const now = new Date()
  // Пропущенный звонок без перезвона дольше 15 дней из «Входящих» уходит (решение владельца 07.12).
  const rows: InboxRow[] = raw
    .map(r => {
      const b = burst.get(r.contact_id)
      const x = b ? { ...r, waiting_since: b } : r
      return { ...x, source_site: site.get(r.contact_id) ?? null, has_history: !!b, state: inboxState(x, now) }
    })
    .filter(r => archive || r.state !== 'stale')
  // Свежие сверху (владелец 08.12): ждущие — по последнему сообщению клиента, остальные — по последнему событию.
  const at = (r: InboxRow) => Date.parse(r.waiting_since ? (r.last_in_at ?? r.last_activity_at) : r.last_activity_at)
  rows.sort((a, b) => at(b) - at(a))
  return NextResponse.json({ rows, since, days, archive, activeDays: ACTIVE_DAYS, seeAll: actor.seeAll })
}
