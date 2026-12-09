// Инструменты коннектора Claude: чтение живых данных и небольшой набор безопасных
// действий. Удаления нет ни в одном инструменте. AmoCRM не трогаем (только наши таблицы).
// Каждый вызов пишется в mcp_audit_log (lib/mcp/server.ts).

import { createServiceClient } from '@/lib/supabase-service'
import { internalAppUrl } from '@/lib/appUrl'
import { listCrews, listInstallers, loadTrips } from '@/lib/installations/installerServer'
import { addDays, buildBoard, isHanging, mskToday, splitOrderNos, type KindFilter, type TripKind } from '@/lib/installations/installers'
import { faultProblem, isFaultCause, lossReport } from '@/lib/installations/faults'
import { REQ_COLS, loadMeasurers, tryBook } from '@/lib/measure/server'
import { measurerStats, type StatRow } from '@/lib/measure/stats'
import { addDays as addDaysMsk, mskToIso } from '@/lib/measure/slots'
import { buildMeasureMessage } from '@/lib/measure/message'
import { isStatPeriod, periodRange, type StatPeriod } from '@/lib/team-stats/period'
import { askSmetaQuestions, dealImages, loadDealBrief, requestSmeta, saveDealSmeta, smetaQueue, type ItemMeta } from '@/lib/deals/smetaServer'
import { briefMissing, SmetaInputError, type SmetaLineInput } from '@/lib/deals/smetaHandoff'
import type { McpPrincipal } from './oauth'
import { ToolInputError } from './errors'
import { isWorkerAlive, loadWorkerStatus } from '@/lib/ownerTasks/worker'
import { CALC_TOOLS } from './calcTools'
import { OWNER_TASK_TOOLS } from './ownerTaskTools'
import { reportSmeta, SMETA_KNOWLEDGE_TOOLS } from './smetaKnowledgeTools'
import { formatSmetaRules, loadSmetaRules } from '@/lib/smeta/knowledge'

type Args = Record<string, unknown>
export type ToolDef = {
  name: string
  title: string
  description: string
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[] }
  readOnly: boolean
  run: (args: Args, who: McpPrincipal) => Promise<unknown>
}

export { ToolInputError }

const ISO = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const str = (v: unknown, max = 2000): string | null => {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t ? t.slice(0, max) : null
}
const date = (v: unknown, name: string): string | null => {
  if (v == null || v === '') return null
  if (typeof v !== 'string' || !ISO.test(v)) throw new ToolInputError(`${name}: дата в формате YYYY-MM-DD`)
  return v
}
const int = (v: unknown, def: number, min: number, max: number) => {
  const n = v == null ? def : Number(v)
  if (!Number.isFinite(n)) return def
  return Math.max(min, Math.min(max, Math.trunc(n)))
}
const svc = (actor?: string) => createServiceClient(actor ? { actor } : undefined)

// Ошибки из функций, которые отвечают NextResponse (tryBook), — в текст.
async function unwrap<T extends object>(r: T | Response): Promise<Exclude<T, Response>> {
  if (r instanceof Response) {
    const body = await r.json().catch(() => ({})) as { error?: string }
    throw new ToolInputError(body.error ?? `Ошибка ${r.status}`)
  }
  return r as Exclude<T, Response>
}

const INSTALL_KINDS: TripKind[] = ['install', 'claim', 'rework', 'stage']
const FAULT_CAUSE_KEYS = ['measure', 'production', 'install', 'other']
const AGENT_KEYS = ['revenue', 'analyst', 'production', 'catalog'] as const

// Источник суммы себестоимости в smeta_estimate (P0 аудита сметчика, 09.12.2026).
export const SMETA_SOURCES = ['calc', 'pricelist', 'fact', 'estimate'] as const
type SmetaSource = typeof SMETA_SOURCES[number]

export const TOOLS: ToolDef[] = [
  {
    name: 'get_overview',
    title: 'Сводка на сегодня',
    description: 'Короткая сводка по системе M-Glass на сегодня (по Москве): монтажи и замеры сегодня и завтра, висящие незакрытые выезды, просроченные замеры, задачи владельца в очереди, упавшие фоновые агенты. Начинай с этого инструмента.',
    inputSchema: { type: 'object', properties: {} },
    readOnly: true,
    async run() {
      const today = mskToday(), tomorrow = addDays(today, 1)
      const db = svc()
      const [trips, measures, tasks, crons] = await Promise.all([
        loadTrips(addDays(today, -30), tomorrow),
        db.from('measure_requests').select('id, status, scheduled_at, client_name, address, measurer_name')
          .in('status', ['new', 'scheduled', 'issue']).limit(1000),
        db.from('owner_tasks').select('id, title, priority, status').in('status', ['queued', 'in_progress']).order('created_at').limit(50),
        db.from('cron_runs').select('job, last_ok_at, last_error, last_error_at'),
      ])
      const m = (measures.data ?? []) as { id: number; status: string; scheduled_at: string | null; client_name: string | null; address: string | null; measurer_name: string | null }[]
      const mDay = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' }) : null)
      const failed = ((crons.data ?? []) as { job: string; last_ok_at: string | null; last_error: string | null; last_error_at: string | null }[])
        .filter(c => c.last_error_at && (!c.last_ok_at || c.last_error_at > c.last_ok_at))
      const brief = (t: (typeof trips)[number]) => ({ id: t.id, order_no: t.order_no, kind: t.kind, time: t.time_from, address: t.address, people: t.crew_members ?? t.crew_name, status: t.status })
      return {
        today,
        installations_today: trips.filter(t => t.scheduled_date === today && t.status !== 'canceled').map(brief),
        installations_tomorrow: trips.filter(t => t.scheduled_date === tomorrow && t.status !== 'canceled').map(brief),
        installations_hanging: trips.filter(t => isHanging(t, today)).map(t => ({ ...brief(t), date: t.scheduled_date })),
        measurements_today: m.filter(r => r.status === 'scheduled' && mDay(r.scheduled_at) === today),
        measurements_tomorrow: m.filter(r => r.status === 'scheduled' && mDay(r.scheduled_at) === tomorrow),
        measurements_unassigned: m.filter(r => r.status === 'new').length,
        measurements_overdue: m.filter(r => r.status === 'scheduled' && r.scheduled_at && r.scheduled_at < new Date().toISOString() && mDay(r.scheduled_at)! < today),
        measurements_with_issue: m.filter(r => r.status === 'issue'),
        owner_tasks_open: tasks.data ?? [],
        background_jobs_failing: failed,
      }
    },
  },
  {
    name: 'list_installations',
    title: 'Монтажи и выезды',
    description: 'Монтажи, рекламации, доработки и этапы за период (по дате выезда). Статусы: planned, done, unfinished, canceled. Вид: install, claim, rework, stage.',
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Начало периода YYYY-MM-DD (по умолчанию сегодня)' },
        to: { type: 'string', description: 'Конец периода YYYY-MM-DD (по умолчанию +7 дней)' },
        status: { type: 'string', enum: ['planned', 'done', 'unfinished', 'canceled'] },
        kind: { type: 'string', enum: INSTALL_KINDS },
        person: { type: 'string', description: 'Имя монтажника — только его выезды' },
        order_no: { type: 'string', description: 'Номер заказа' },
      },
    },
    readOnly: true,
    async run(a) {
      const today = mskToday()
      const from = date(a.from, 'from') ?? today
      const to = date(a.to, 'to') ?? addDays(from, 7)
      let trips = await loadTrips(from, to)
      if (a.status) trips = trips.filter(t => t.status === a.status)
      if (a.kind) trips = trips.filter(t => t.kind === a.kind)
      const person = str(a.person)?.toLowerCase()
      if (person) trips = trips.filter(t => [...(t.crew_members ?? []), t.crew_name ?? ''].some(n => n.toLowerCase().includes(person)))
      const order = str(a.order_no)
      if (order) trips = trips.filter(t => t.order_no.includes(order) || (t.order_nos ?? []).includes(order))
      return { from, to, count: trips.length, installations: trips }
    },
  },
  {
    name: 'list_measurements',
    title: 'Замеры',
    description: 'Заявки на замер: клиент, адрес, замерщик, время, статус (new — в пуле без замерщика, scheduled, done, issue, cancelled). Период — по времени замера, а для новых — без даты.',
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'YYYY-MM-DD' },
        to: { type: 'string', description: 'YYYY-MM-DD' },
        status: { type: 'string', enum: ['new', 'scheduled', 'done', 'issue', 'cancelled'] },
        query: { type: 'string', description: 'Поиск по клиенту, адресу, телефону, номеру сделки' },
        limit: { type: 'number', description: 'До 200, по умолчанию 50' },
      },
    },
    readOnly: true,
    async run(a) {
      let q = svc().from('measure_requests').select(REQ_COLS).order('scheduled_at', { ascending: true, nullsFirst: true }).limit(int(a.limit, 50, 1, 200))
      const from = date(a.from, 'from'), to = date(a.to, 'to')
      if (from) q = q.gte('scheduled_at', mskToIso(from, '00:00'))
      if (to) q = q.lt('scheduled_at', mskToIso(addDaysMsk(to, 1), '00:00'))
      if (typeof a.status === 'string') q = q.eq('status', a.status)
      const s = str(a.query, 100)?.replace(/[,()%*]/g, ' ')
      if (s) q = q.or(`client_name.ilike.*${s}*,address.ilike.*${s}*,phone.ilike.*${s}*,deal_number.ilike.*${s}*`)
      const { data, error } = await q
      if (error) throw new Error(error.message)
      return { count: data?.length ?? 0, measurements: data ?? [] }
    },
  },
  {
    name: 'installer_stats',
    title: 'Рейтинг бригад и монтажников',
    description: 'Статистика и рейтинг бригад и монтажников за период: сделано, не закончено, висит, рекламации, «с первого раза». В losses — «где теряем»: доделки и рекламации по причинам (measure — замер, production — производство, install — монтаж, other, unknown — не разобрано) и доля монтажей с первого раза по бригадам и людям; unclassified — выезды без причины.',
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'YYYY-MM-DD, по умолчанию начало месяца' },
        to: { type: 'string', description: 'YYYY-MM-DD, по умолчанию сегодня' },
        kind: { type: 'string', enum: ['all', ...INSTALL_KINDS] },
      },
    },
    readOnly: true,
    async run(a) {
      const today = mskToday()
      const from = date(a.from, 'from') ?? `${today.slice(0, 7)}-01`
      const to = date(a.to, 'to') ?? today
      const kind = (['all', ...INSTALL_KINDS].includes(a.kind as string) ? a.kind : 'all') as KindFilter
      const loadFrom = [addDays(today, -90), from].sort()[0]
      const loadTo = [addDays(to, 60), today].sort().at(-1)!
      const [installers, crews, trips] = await Promise.all([listInstallers(), listCrews(), loadTrips(loadFrom, loadTo)])
      const { unclassified, ...losses } = lossReport(trips, installers, crews, { from, to })
      return {
        from, to, kind, ...buildBoard(installers, crews, trips, { from, to, today, kind }),
        losses: { ...losses, unclassified: unclassified.map(t => ({ id: t.id, date: t.scheduled_date, order_no: t.order_no, kind: t.kind, title: t.title, people: t.crew_members ?? t.crew_name, result_note: t.result_note })) },
      }
    },
  },
  {
    name: 'measurer_stats',
    title: 'Рейтинг замерщиков',
    description: 'Статистика замерщиков за период: проведено (новые/повторные), отменено, висит, сложности, впереди, выручка выездов.',
    inputSchema: { type: 'object', properties: { period: { type: 'string', enum: ['7d', '30d', 'month', 'prev_month'] } } },
    readOnly: true,
    async run(a) {
      const period: StatPeriod = isStatPeriod(a.period) ? a.period : '30d'
      const today = mskToday()
      const range = periodRange(period, today)
      const fromIso = `"${mskToIso(range.from, '00:00')}"`, toIso = `"${mskToIso(addDaysMsk(range.to, 1), '00:00')}"`
      const db = svc()
      const { data, error } = await db.from('measure_requests')
        .select('id, status, is_repeat, measurer_id, measurer_name, scheduled_at, cancelled_at, visit_price, actual_price, visit_payment, result_note, photos')
        .not('measurer_id', 'is', null)
        .or(`status.in.(scheduled,issue),and(status.eq.done,scheduled_at.gte.${fromIso},scheduled_at.lt.${toIso}),and(status.eq.cancelled,cancelled_at.gte.${fromIso},cancelled_at.lt.${toIso})`)
        .limit(5000)
      if (error) throw new Error(error.message)
      const measurers = await loadMeasurers(db)
      return { period, range, stats: measurerStats((data ?? []) as StatRow[], measurers.map(m => ({ id: m.id, name: m.name })), range, today) }
    },
  },
  {
    name: 'list_orders',
    title: 'Заказы',
    description: 'Заказы (производство): номер, клиент, тип, сумма, маржа, статус, оплата, сроки. Свежие сверху.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', description: 'Статус заказа, например in_work, pending_approval, done' },
        query: { type: 'string', description: 'Поиск по номеру, клиенту, адресу' },
        limit: { type: 'number', description: 'До 200, по умолчанию 30' },
      },
    },
    readOnly: true,
    async run(a) {
      let q = svc().from('orders')
        .select('id, number, custom_number, client_name, object_address, order_type, status, payment_status, total_sale_price, gross_profit, margin_percent, margin_status, prepayment_amount, deadline, planned_completion_date, actual_completion_date, assembly_status, amo_deal_url, created_at')
        .order('created_at', { ascending: false }).limit(int(a.limit, 30, 1, 200))
      if (typeof a.status === 'string') q = q.eq('status', a.status)
      const s = str(a.query, 100)?.replace(/[,()%*]/g, ' ')
      if (s) q = q.or(`number.ilike.*${s}*,custom_number.ilike.*${s}*,client_name.ilike.*${s}*,object_address.ilike.*${s}*`)
      const { data, error } = await q
      if (error) throw new Error(error.message)
      return { count: data?.length ?? 0, orders: data ?? [] }
    },
  },
  {
    name: 'agents_status',
    title: 'Состояние агентов и фоновых задач',
    description: 'Когда последний раз успешно отработал каждый фоновый агент/крон (AI-агенты, сводки, синхронизации), последние ошибки, и жив ли воркер очереди задач владельца.',
    inputSchema: { type: 'object', properties: {} },
    readOnly: true,
    async run() {
      const db = svc()
      const [crons, workers] = await Promise.all([
        db.from('cron_runs').select('job, last_started_at, last_ok_at, last_error, last_error_at, last_ms').order('job'),
        loadWorkerStatus(db),
      ])
      const jobs = ((crons.data ?? []) as { job: string; last_ok_at: string | null; last_error_at: string | null }[])
        .map(c => ({ ...c, failing: !!c.last_error_at && (!c.last_ok_at || c.last_error_at > c.last_ok_at) }))
      return {
        jobs,
        ai_agents_runnable: AGENT_KEYS,
        task_workers: workers.latest ? [workers.latest, ...workers.live.filter(w => w.worker_id !== workers.latest!.worker_id)].map(w => ({ ...w, alive: isWorkerAlive(w) })) : [],
      }
    },
  },
  {
    name: 'list_owner_tasks',
    title: 'Задачи владельца',
    description: 'Очередь задач владельца (из Telegram-бота и из Claude), которые забирают агенты-исполнители.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['queued', 'in_progress', 'done', 'cancelled', 'open'], description: 'open = queued + in_progress (по умолчанию)' },
        limit: { type: 'number', description: 'До 100, по умолчанию 30' },
      },
    },
    readOnly: true,
    async run(a) {
      let q = svc().from('owner_tasks').select('id, title, details, category, priority, source, status, result_note, claimed_by, created_at, updated_at')
        .order('created_at', { ascending: false }).limit(int(a.limit, 30, 1, 100))
      const st = typeof a.status === 'string' ? a.status : 'open'
      q = st === 'open' ? q.in('status', ['queued', 'in_progress']) : q.eq('status', st)
      const { data, error } = await q
      if (error) throw new Error(error.message)
      return { tasks: data ?? [] }
    },
  },

  // ── Действия (безопасные, без удаления) ──
  {
    name: 'create_installation',
    title: 'Создать монтаж',
    description: 'Создать выезд в «Монтажах»: монтаж, рекламацию, доработку или этап. Обязательно: номер заказа и кто едет (имена монтажников).',
    inputSchema: {
      type: 'object',
      properties: {
        order_no: { type: 'string', description: 'Номер заказа; несколько — через +' },
        people: { type: 'array', items: { type: 'string' }, description: 'Кто едет — имена монтажников' },
        kind: { type: 'string', enum: INSTALL_KINDS, description: 'По умолчанию install' },
        fault_cause: { type: 'string', enum: FAULT_CAUSE_KEYS, description: 'Обязательно для rework и claim: measure (замер), production (производство), install (монтаж), other (другое — тогда fault_note обязательно)' },
        fault_note: { type: 'string', description: 'Что именно не так' },
        scheduled_date: { type: 'string', description: 'YYYY-MM-DD' },
        time_from: { type: 'string', description: 'ЧЧ:ММ' },
        time_to: { type: 'string', description: 'ЧЧ:ММ' },
        title: { type: 'string', description: 'Что монтируем' },
        client_name: { type: 'string' },
        phone: { type: 'string' },
        address: { type: 'string' },
        entry_note: { type: 'string', description: 'Подъезд, этаж, домофон' },
        comment: { type: 'string' },
      },
      required: ['order_no', 'people'],
    },
    readOnly: false,
    async run(a, who) {
      const orderNos = splitOrderNos(str(a.order_no, 200) ?? '')
      if (!orderNos.length) throw new ToolInputError('Укажите номер заказа')
      const people = Array.isArray(a.people) ? a.people.map(p => str(p, 100)).filter((p): p is string => !!p) : []
      if (!people.length) throw new ToolInputError('Кто едет? Укажите имена монтажников')
      const kind = (INSTALL_KINDS.includes(a.kind as TripKind) ? a.kind : 'install') as TripKind
      const faultNote = str(a.fault_note, 500)
      const faultErr = faultProblem(kind, a.fault_cause, faultNote)
      if (faultErr) throw new ToolInputError(faultErr)
      const followUp = kind === 'rework' || kind === 'claim'
      for (const t of ['time_from', 'time_to'] as const) if (a[t] != null && a[t] !== '' && !TIME.test(String(a[t]))) throw new ToolInputError(`${t}: время ЧЧ:ММ`)
      const row = {
        order_no: orderNos.join('+'), order_nos: orderNos, kind, crew_members: people,
        fault_cause: followUp ? a.fault_cause : null, fault_note: followUp ? faultNote : null,
        scheduled_date: date(a.scheduled_date, 'scheduled_date'),
        time_from: str(a.time_from, 5), time_to: str(a.time_to, 5),
        title: str(a.title, 500), client_name: str(a.client_name, 200), phone: str(a.phone, 50),
        address: str(a.address, 500), entry_note: str(a.entry_note, 500), comment: str(a.comment),
        status: 'planned', created_by: `${who.name ?? 'Владелец'} (Claude)`,
      }
      const { data, error } = await svc(who.userId).from('installations').insert(row).select('id, order_no, kind, scheduled_date, crew_members, status').single()
      if (error) throw new Error(error.message)
      return { ok: true, installation: data }
    },
  },
  {
    name: 'mark_installation',
    title: 'Отметить выезд',
    description: 'Отметить выезд: done (сделано), unfinished (не закончено, нужен ещё выезд) или planned (вернуть в план). Можно добавить итог. У доделки и рекламации можно поставить причину (fault_cause) — так разбирают выезды без причины из installer_stats.losses.unclassified.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: 'id выезда из list_installations' },
        status: { type: 'string', enum: ['done', 'unfinished', 'planned'] },
        result_note: { type: 'string', description: 'Итог: что сделано / что осталось' },
        fault_cause: { type: 'string', enum: FAULT_CAUSE_KEYS, description: 'Только для rework/claim: measure, production, install, other' },
        fault_note: { type: 'string', description: 'Пояснение причины; для other обязательно' },
      },
      required: ['id', 'status'],
    },
    readOnly: false,
    async run(a, who) {
      const id = Number(a.id)
      if (!Number.isInteger(id)) throw new ToolInputError('id выезда — число')
      const status = a.status
      if (status !== 'done' && status !== 'unfinished' && status !== 'planned') throw new ToolInputError('status: done | unfinished | planned')
      const closed = status !== 'planned'
      const patch: Record<string, unknown> = {
        status,
        closed_at: closed ? new Date().toISOString() : null,
        closed_by: closed ? 'office' : null,
      }
      const note = str(a.result_note)
      if (note) patch.result_note = note
      if (a.fault_cause != null) {
        if (!isFaultCause(a.fault_cause)) throw new ToolInputError('fault_cause: measure | production | install | other')
        const { data: cur } = await svc().from('installations').select('kind').eq('id', id).maybeSingle()
        const k = (cur as { kind?: string } | null)?.kind ?? ''
        if (k !== 'rework' && k !== 'claim') throw new ToolInputError('Причина нужна только доделке и рекламации')
        const fnote = str(a.fault_note, 500)
        const err = faultProblem(k, a.fault_cause, fnote)
        if (err) throw new ToolInputError(err)
        patch.fault_cause = a.fault_cause
        patch.fault_note = fnote
      }
      const { data, error } = await svc(who.userId).from('installations').update(patch).eq('id', id).neq('status', 'canceled')
        .select('id, order_no, status, result_note, scheduled_date').maybeSingle()
      if (error) throw new Error(error.message)
      if (!data) throw new ToolInputError('Выезд не найден или отменён')
      return { ok: true, installation: data }
    },
  },
  {
    name: 'create_measurement',
    title: 'Создать замер',
    description: 'Создать заявку на замер. Без замерщика — уходит в пул (замерщик договорится сам). С measurer_name + date + time — сразу назначается с проверкой пересечений и выходных.',
    inputSchema: {
      type: 'object',
      properties: {
        client_name: { type: 'string' },
        address: { type: 'string' },
        phone: { type: 'string' },
        scope: { type: 'string', description: 'Что меряем' },
        notes: { type: 'string' },
        deal_number: { type: 'string' },
        visit_price: { type: 'number', description: 'Цена выезда, ₽' },
        measurer_name: { type: 'string', description: 'Имя замерщика для назначения сразу' },
        date: { type: 'string', description: 'YYYY-MM-DD' },
        time: { type: 'string', description: 'ЧЧ:ММ по Москве' },
      },
      required: ['client_name', 'address'],
    },
    readOnly: false,
    async run(a, who) {
      const client_name = str(a.client_name, 200), address = str(a.address, 500)
      if (!client_name) throw new ToolInputError('Укажите имя клиента')
      if (!address) throw new ToolInputError('Укажите адрес объекта')
      const visit_price = Math.max(0, Number(a.visit_price) || 0)
      const fields = {
        deal_number: str(a.deal_number, 50), client_name, phone: str(a.phone, 50), amo_url: null,
        address, scope: str(a.scope), notes: str(a.notes), visit_price, payer: null, is_repeat: false,
      }
      const db = svc(who.userId)
      let sched: Record<string, unknown> = { status: 'new' }
      const mName = str(a.measurer_name, 100)
      if (mName) {
        const all = await loadMeasurers(db)
        const found = all.filter(m => m.name.toLowerCase().includes(mName.toLowerCase()))
        if (found.length !== 1) throw new ToolInputError(found.length ? `Несколько замерщиков подходят: ${found.map(m => m.name).join(', ')}` : `Замерщик не найден. Есть: ${all.map(m => m.name).join(', ')}`)
        const ok = await unwrap(await tryBook(db, { measurerId: found[0].id, date: a.date, time: a.time }))
        sched = { status: 'scheduled', measurer_id: ok.measurer.id, measurer_name: ok.measurer.name, scheduled_at: ok.startIso, duration_min: ok.durationMin, travel_min: ok.travelMin }
      }
      const { data, error } = await db.from('measure_requests').insert({
        ...fields, ...sched,
        structured_text: buildMeasureMessage({ ...fields, manager_name: who.name }),
        manager_id: who.userId, manager_name: who.name, measurer_fee: visit_price,
      }).select('id, client_name, address, status, measurer_name, scheduled_at').single()
      if (error) throw new Error(error.message)
      return { ok: true, measurement: data }
    },
  },
  {
    name: 'create_owner_task',
    title: 'Поставить задачу агенту',
    description: 'Поставить задачу в очередь владельца — её забирает агент-исполнитель (разработка, продажи, производство и т.д.).',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Коротко, что сделать' },
        details: { type: 'string' },
        category: { type: 'string', enum: ['production', 'sales', 'finance', 'marketing', 'it', 'other'] },
        priority: { type: 'string', enum: ['low', 'normal', 'high'] },
      },
      required: ['title'],
    },
    readOnly: false,
    async run(a, who) {
      const title = str(a.title, 300)
      if (!title) throw new ToolInputError('Нужен заголовок задачи')
      const details = str(a.details, 5000)
      const category = ['production', 'sales', 'finance', 'marketing', 'it', 'other'].includes(a.category as string) ? a.category : 'other'
      const priority = ['low', 'normal', 'high'].includes(a.priority as string) ? a.priority : 'normal'
      const { data, error } = await svc(who.userId).from('owner_tasks').insert({
        raw_text: details ? `${title}\n\n${details}` : title, title, details, category, priority,
        source: 'claude', status: 'queued', created_by: who.userId,
      }).select('id, title, category, priority, status').single()
      if (error) throw new Error(error.message)
      return { ok: true, task: data }
    },
  },
  {
    name: 'smeta_queue',
    title: 'Очередь сметчика',
    description: 'Сделки, которые менеджер или агент продаж передал сметчику и которые ждут сметы (в том числе с ответами менеджера на вопросы сметчика): клиент, адрес, изделие, заметка менеджера и чего не хватает в данных. Дальше — deal_brief по deal_id.',
    inputSchema: { type: 'object', properties: { limit: { type: 'number', description: 'до 50, по умолчанию 20' } } },
    readOnly: true,
    async run(a) {
      return { queue: await smetaQueue(svc(), int(a.limit, 20, 1, 50)) }
    },
  },
  {
    name: 'deal_brief',
    title: 'Пакет сделки для сметы',
    description: 'Всё, что CRM знает о розничной сделке для сметы (плюс smeta_rules — действующие правила сметчика из базы приложения, применяй их): клиент, адрес, изделие, этап, замеры (что мерили, итог, фото), чертежи и файлы, расчёты калькулятора с входными данными, конфигурация с сайта, договорённости из заметок, уже выпущенные КП и договоры. И проверка агента продаж — чего не хватает (blocking: без этого смету не давать, а вернуть менеджеру вопросом).',
    inputSchema: { type: 'object', properties: { deal_id: { type: 'number' } }, required: ['deal_id'] },
    readOnly: true,
    async run(a) {
      const dealId = int(a.deal_id, 0, 0, Number.MAX_SAFE_INTEGER)
      if (!dealId) throw new ToolInputError('Нужен deal_id')
      const db = svc()
      const brief = await loadDealBrief(db, dealId)
      if (!brief) throw new ToolInputError('Сделка не найдена')
      // Вопросы сметчика и ответы менеджера по открытой заявке — часть пакета.
      const [{ data: open }, rules] = await Promise.all([
        db.from('deal_estimates').select('id, status, request_note, questions')
          .eq('deal_id', dealId).in('status', ['requested', 'questions']).order('created_at', { ascending: false }).limit(1).maybeSingle(),
        loadSmetaRules(db),
      ])
      // Правила сметчика из базы приложения едут в каждый пакет — их не надо помнить во вкладке.
      return { brief, missing: briefMissing(brief), request: open ?? null, smeta_rules: formatSmetaRules(rules) || null }
    },
  },
  {
    name: 'smeta_request',
    title: 'Передать сделку сметчику',
    description: 'То же, что кнопка «Передать сметчику» в карточке сделки: снимок пакета сделки и проверка, чего не хватает. Для агента продаж.',
    inputSchema: { type: 'object', properties: { deal_id: { type: 'number' }, note: { type: 'string', description: 'что важно сметчику' } }, required: ['deal_id'] },
    readOnly: false,
    async run(a, who) {
      const dealId = int(a.deal_id, 0, 0, Number.MAX_SAFE_INTEGER)
      if (!dealId) throw new ToolInputError('Нужен deal_id')
      try {
        const r = await requestSmeta(svc(who.userId), dealId, { id: who.userId, name: who.name ? `${who.name} (Claude)` : 'Claude' }, str(a.note, 1000))
        return { ok: true, estimate_id: (r.estimate as { id: number }).id, missing: r.missing }
      } catch (e) {
        if (e instanceof SmetaInputError) throw new ToolInputError(e.message)
        throw e
      }
    },
  },
  {
    name: 'deal_images',
    title: 'Фото и чертежи сделки',
    description: 'Картинки сделки для сметы: файлы из «Чертёж и файлы» и фото замеров (до 4 за вызов, сжатые). Сними с них габариты; что не читается или неоднозначно (размер, стекло, тип открывания, крепление, куда упирается) — не угадывай, а спроси менеджера через smeta_ask. PDF возвращается ссылкой. file_id — конкретный файл.',
    inputSchema: { type: 'object', properties: { deal_id: { type: 'number' }, file_id: { type: 'number' }, limit: { type: 'number', description: '1–6, по умолчанию 4' } }, required: ['deal_id'] },
    readOnly: true,
    async run(a) {
      const dealId = int(a.deal_id, 0, 0, Number.MAX_SAFE_INTEGER)
      if (!dealId) throw new ToolInputError('Нужен deal_id')
      try {
        const r = await dealImages(svc(), dealId, { fileId: a.file_id != null ? int(a.file_id, 0, 0, Number.MAX_SAFE_INTEGER) || null : null, limit: int(a.limit, 4, 1, 6) })
        return { shown: r.shown, skipped: r.skipped, _images: r.images }
      } catch (e) {
        if (e instanceof SmetaInputError) throw new ToolInputError(e.message)
        throw e
      }
    },
  },
  {
    name: 'smeta_ask',
    title: 'Спросить менеджера',
    description: 'Уточняющие вопросы менеджеру по сделке, когда по фото или пакету чего-то не понять. Вопросы появятся в карточке сделки в блоке «Сметчик»; ответ вернёт заявку в smeta_queue, ответы — в deal_brief (request.questions). Один вопрос — одна вещь, коротко и с вариантами, если они есть.',
    inputSchema: { type: 'object', properties: { deal_id: { type: 'number' }, questions: { type: 'array', items: { type: 'string' } } }, required: ['deal_id', 'questions'] },
    readOnly: false,
    async run(a, who) {
      const dealId = int(a.deal_id, 0, 0, Number.MAX_SAFE_INTEGER)
      if (!dealId) throw new ToolInputError('Нужен deal_id')
      const qs = Array.isArray(a.questions) ? (a.questions as unknown[]).map(q => str(q, 500)).filter((q): q is string => !!q) : []
      try {
        const r = await askSmetaQuestions(svc(who.userId), dealId, qs, who.name ? `${who.name} (Claude)` : 'Claude')
        await reportSmeta(`Сделка #${dealId}: ${qs.length} вопрос(а) менеджеру`, 'info')
        return { ok: true, estimate_id: (r as { id: number }).id, status: 'questions' }
      } catch (e) {
        if (e instanceof SmetaInputError) throw new ToolInputError(e.message)
        throw e
      }
    },
  },
  {
    name: 'smeta_estimate',
    title: 'Смета по сделке → черновик КП',
    description: 'Сметчик отдаёт себестоимость по строкам, цену считает приложение формулой сметчика от ИП (розница): цена = себестоимость / (1 − маржа − налог − проценты чека), цель 40%, минимум 30%, брак по ставке. Цену не называй сам — бери из ответа. lines: позиция КП (item) + статья (label) + сумма как платим (amount) + группа (product | install | delivery) + источник суммы (source: calc | pricelist | fact | estimate). Суммы бери из калькулятора (shower_quote) или прайса, не придумывай; estimate — только когда источника нет, такие строки уходят менеджеру на проверку. Не забывай доставку и монтаж (4 500 ₽ за стекло + 3 500 ₽ доставка). Правила себестоимости — smeta_rules. Монтаж и доставка — отдельные позиции с названиями «Монтаж…» и «Доставка…»: договор делит сумму по названиям. own: true — своя операция цеха на окладе (видна, в цену не идёт). items_meta: описание, размеры, количество для позиций КП. make_kp: true — создать черновик КП в сделке на менеджера сделки; менеджер проверяет и отправляет.',
    inputSchema: {
      type: 'object',
      properties: {
        deal_id: { type: 'number' },
        lines: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              item: { type: 'string' }, label: { type: 'string' }, amount: { type: 'number' },
              group: { type: 'string', enum: ['product', 'install', 'delivery'] }, own: { type: 'boolean' }, how: { type: 'string' },
              source: { type: 'string', enum: [...SMETA_SOURCES], description: 'откуда сумма: calc — калькулятор приложения (shower_quote и др.), pricelist — прайс/справочник с датой, fact — факт закупки, estimate — оценка сметчика (помечается в смете и КП на проверку)' },
            },
            required: ['item', 'label', 'amount', 'source'],
          },
        },
        items_meta: { type: 'object', description: '{ "<позиция>": { desc, dimensions, qty } }' },
        note: { type: 'string', description: 'допущения сметчика' },
        make_kp: { type: 'boolean' },
      },
      required: ['deal_id', 'lines'],
    },
    readOnly: false,
    async run(a, who) {
      const dealId = int(a.deal_id, 0, 0, Number.MAX_SAFE_INTEGER)
      if (!dealId) throw new ToolInputError('Нужен deal_id')
      if (!Array.isArray(a.lines) || a.lines.length === 0 || a.lines.length > 200) throw new ToolInputError('lines: от 1 до 200 строк')
      // Каждая сумма — с источником (P0 аудита сметчика, 09.12.2026): сумму не выдумываем.
      // Оценка допустима, но видна: в «как посчитано» и в допущениях сметы.
      const raw = a.lines as Record<string, unknown>[]
      const noSource = raw.filter(l => !SMETA_SOURCES.includes(l.source as SmetaSource)).map(l => String(l.label ?? l.item ?? '?'))
      if (noSource.length) throw new ToolInputError(`У каждой строки нужен source (${SMETA_SOURCES.join(' | ')}). Без источника: ${noSource.slice(0, 5).join(', ')}`)
      const lines: SmetaLineInput[] = raw.map(l => {
        const how = str(l.how, 300) ?? undefined
        const est = l.source === 'estimate'
        return {
          item: String(l.item ?? ''), label: String(l.label ?? ''), amount: Number(l.amount),
          group: (['product', 'install', 'delivery'] as const).find(g => g === l.group),
          own: l.own === true, how: est ? `[оценка] ${how ?? ''}`.trim() : how,
        }
      })
      const estimated = raw.filter(l => l.source === 'estimate' && l.own !== true).map(l => `${String(l.label)} — ${Math.round(Number(l.amount))} ₽`)
      const meta = (a.items_meta && typeof a.items_meta === 'object' ? a.items_meta : {}) as ItemMeta
      try {
        const r = await saveDealSmeta(svc(who.userId), dealId, {
          lines, meta,
          note: [str(a.note, 2000), estimated.length ? `Оценочные строки (проверить по прайсу или факту): ${estimated.join('; ')}` : null].filter(Boolean).join('\n') || null,
          makeKp: a.make_kp === true, by: who.name ? `${who.name} (Claude)` : 'Claude',
        })
        await reportSmeta(`Смета по сделке #${dealId}: цена для цели ${Math.round(r.smeta.priceTarget).toLocaleString('ru-RU')} ₽${r.kp ? `, черновик КП №${r.kp.number}` : ''}`)
        return { ok: true, estimate_id: (r.estimate as { id: number }).id, smeta: r.smeta, estimated_lines: estimated, kp: r.kp ? { ...r.kp, url: `/kp?edit=${r.kp.id}` } : null }
      } catch (e) {
        if (e instanceof SmetaInputError) throw new ToolInputError(e.message)
        throw e
      }
    },
  },
  {
    name: 'run_agent',
    title: 'Запустить AI-агента',
    description: 'Запустить фонового AI-агента вне расписания: revenue (выручка), analyst (аналитик), production (производство), catalog (каталог). Возвращает его ответ.',
    inputSchema: { type: 'object', properties: { agent: { type: 'string', enum: [...AGENT_KEYS] } }, required: ['agent'] },
    readOnly: false,
    async run(a) {
      const key = a.agent as string
      if (!(AGENT_KEYS as readonly string[]).includes(key)) throw new ToolInputError(`agent: ${AGENT_KEYS.join(' | ')}`)
      const base = internalAppUrl()
      if (!base || !process.env.CRON_SECRET) throw new Error('Не задан адрес приложения или CRON_SECRET')
      const res = await fetch(`${base}/api/cron/agent-${key}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.CRON_SECRET}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(55_000),
      })
      const text = await res.text()
      let body: unknown = text
      try { body = JSON.parse(text) } catch { /* текстовый ответ */ }
      return { status: res.status, result: body }
    },
  },
]

TOOLS.splice(TOOLS.findIndex(t => !t.readOnly), 0, ...CALC_TOOLS)
TOOLS.push(...OWNER_TASK_TOOLS)
TOOLS.splice(TOOLS.findIndex(t => t.name === 'smeta_estimate') + 1, 0, ...SMETA_KNOWLEDGE_TOOLS)

export const TOOL_BY_NAME = new Map(TOOLS.map(t => [t.name, t]))
