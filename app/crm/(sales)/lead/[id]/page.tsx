import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { NextResponse } from 'next/server'
import { amoGet, getDomain, getPipelines } from '@/lib/amocrm'
import { getAmoUserNames } from '@/lib/amoPeople'
import { requireCrmActor } from '@/lib/crm/crmActor'
import { createServiceClient } from '@/lib/supabase-service'
import { formatPhone, phoneKey } from '@/lib/b2c/phoneKey'
import { docsOfAmoLead, KIND_RU, loadDocuments } from '@/lib/crm/documents'
import CallButton from '@/app/crm/CallButton'

// Карточка сделки amo внутри CRM (владелец 08.12: «нажимаю на карточку — перекидывает в amo,
// так быть не должно»). amo только читается (GET): сделка, контакт, примечания, задачи.
// Права — как у воронки: владелец и РОП видят все сделки, менеджер — где он ответственный.
// Чужая сделка для менеджера — «не найдена», не подтверждаем, что она есть.
export const dynamic = 'force-dynamic'
export const maxDuration = 30

type CF = { field_id: number; field_name: string; field_code?: string | null; values?: { value?: unknown; enum_code?: string | null }[] }
type Lead = {
  id: number; name: string; price: number | null; responsible_user_id: number; created_by: number
  pipeline_id: number; status_id: number; created_at: number; updated_at: number; closed_at: number | null
  closest_task_at: number | null; loss_reason_id?: number | null
  custom_fields_values?: CF[] | null
  _embedded?: { contacts?: { id: number; is_main?: boolean }[]; tags?: { name: string }[]; loss_reason?: { name: string }[] }
}
type Contact = { id: number; name: string; custom_fields_values?: CF[] | null }
type Note = { id: number; note_type: string; created_by: number; created_at: number; params?: { text?: string; duration?: number; phone?: string; link?: string; original_name?: string; service?: string; uniq?: string } }
type Task = { id: number; text: string; complete_till: number; is_completed: boolean; responsible_user_id: number; result?: { text?: string } | null; task_type_id: number }

const TABS = [
  { id: 'main', label: 'Сделка' },
  { id: 'feed', label: 'Лента' },
  { id: 'tasks', label: 'Задачи' },
  { id: 'docs', label: 'Документы' },
] as const
type Tab = (typeof TABS)[number]['id']

const rub = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`
const at = (sec: number) => new Date(sec * 1000).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' })
const day = (s: string) => new Date(s).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'Europe/Moscow' })
const PANEL = 'rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)]'
const SECT = 'text-[11px] font-semibold uppercase tracking-[.4px] text-[var(--mg-label3)]'
const BTN = 'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[8px] border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-2.5 text-[13px] text-[var(--mg-label)] hover:bg-[var(--mg-fill2)]'
const WON = 142
// Серверная страница рендерится один раз на запрос — «сейчас» для просрочки задач.
const nowSec = () => Date.now() / 1000
const LOST = 143

function cfText(f: CF): string {
  return (f.values ?? []).map(v => {
    const x = v.value
    if (typeof x === 'boolean') return x ? 'да' : 'нет'
    if (typeof x === 'number' && /дата|date/i.test(f.field_name) && x > 1e9) return new Date(x * 1000).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' })
    return x == null ? '' : String(x)
  }).filter(Boolean).join(', ')
}
const phonesOf = (c: Contact) => (c.custom_fields_values ?? []).filter(f => f.field_code === 'PHONE')
  .flatMap(f => (f.values ?? []).map(v => phoneKey(v.value))).filter((x): x is string => !!x)

const NOTE_RU: Record<string, string> = {
  call_in: 'Входящий звонок', call_out: 'Исходящий звонок', sms_in: 'Входящее SMS', sms_out: 'Исходящее SMS',
  attachment: 'Файл', service_message: 'Сообщение сервиса', extended_service_message: 'Сообщение сервиса',
  message_cashier: 'Касса', geolocation: 'Геолокация', invoice_paid: 'Счёт оплачен',
}

export default async function AmoLeadPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const actor = await requireCrmActor()
  if (actor instanceof NextResponse) redirect('/crm/pipeline')
  const id = Number((await params).id)
  if (!Number.isInteger(id) || id <= 0) notFound()
  const sp = await searchParams
  const tab: Tab = TABS.find(t => t.id === sp.tab)?.id ?? 'main'

  const got = await amoGet<Lead>(`/leads/${id}`, { with: 'contacts,loss_reason' }).then(l => ({ l }), (e: Error) => ({ err: e.message }))
  if ('err' in got) return <Fail text={`amo не ответил: ${got.err.slice(0, 160)}`} id={id} />
  if (!got.l) notFound()
  const lead: Lead = got.l
  const own = actor.seeAll || (actor.amoUserId != null && lead.responsible_user_id === actor.amoUserId)

  const contactIds = (lead._embedded?.contacts ?? []).sort((a, b) => Number(!!b.is_main) - Number(!!a.is_main)).slice(0, 3).map(c => c.id)
  const [pipelines, people, contacts, notes, tasks] = await Promise.all([
    getPipelines().catch(() => []),
    getAmoUserNames().catch(() => [] as { id: number; name: string }[]),
    Promise.all(contactIds.map(cid => amoGet<Contact>(`/contacts/${cid}`).catch(() => null))).then(x => x.filter((c): c is Contact => !!c)),
    tab === 'feed' ? amoGet<{ _embedded?: { notes?: Note[] } }>(`/leads/${id}/notes`, { limit: '250' }).then(d => d?._embedded?.notes ?? [], () => null) : Promise.resolve([] as Note[]),
    amoGet<{ _embedded?: { tasks?: Task[] } }>('/tasks', { 'filter[entity_type]': 'leads', 'filter[entity_id][]': [String(id)], limit: '100' }).then(d => d?._embedded?.tasks ?? [], () => null),
  ])
  const names = new Map(people.map(p => [p.id, p.name]))
  const pipe = pipelines.find(p => p.id === lead.pipeline_id)
  const stage = lead.status_id === WON ? 'Успешно реализовано' : lead.status_id === LOST ? 'Закрыто и не реализовано'
    : pipe?._embedded.statuses.find(s => s.id === lead.status_id)?.name ?? `этап ${lead.status_id}`
  const phones = [...new Set(contacts.flatMap(phonesOf))]

  // Менеджер видит сделку, где он ответственный в amo, или сделку своего клиента из «Входящих»
  // (contacts.owner_user_id) — как список сделок клиента во «Входящих». Иначе — «не найдена».
  const svc = createServiceClient()
  const { data: chans } = phones.length
    ? await svc.from('contact_channels').select('contact_id, contacts!inner(owner_user_id)').in('kind', ['phone', 'whatsapp']).in('value', phones).limit(20)
    : { data: [] }
  const clientRows = (chans ?? []) as unknown as { contact_id: number; contacts: { owner_user_id: string | null } | { owner_user_id: string | null }[] }[]
  const ownerOf = (r: (typeof clientRows)[number]) => (Array.isArray(r.contacts) ? r.contacts[0]?.owner_user_id : r.contacts?.owner_user_id) ?? null
  if (!own && !clientRows.some(r => ownerOf(r) === actor.userId)) notFound()
  const inboxId = (clientRows.find(r => ownerOf(r) === actor.userId) ?? clientRows[0])?.contact_id ?? null
  const fields = (lead.custom_fields_values ?? []).map(f => ({ name: f.field_name, text: cfText(f) })).filter(f => f.text)
  const tags = (lead._embedded?.tags ?? []).map(t => t.name)
  const lossReason = lead._embedded?.loss_reason?.[0]?.name ?? null
  const openTasks = (tasks ?? []).filter(t => !t.is_completed).sort((a, b) => a.complete_till - b.complete_till)
  const now = nowSec()

  const docs = tab === 'docs' || tab === 'main' ? await loadDocuments(svc, null).then(r => ({ rows: docsOfAmoLead(r.rows, id, phones), errors: r.errors })) : null
  const amoUrl = `https://${getDomain()}/leads/detail/${id}`

  return (
    <div className="mx-auto max-w-[880px] px-4 py-5 md:px-6">
      <div className="text-[13px]"><Link href="/crm/pipeline" className="text-[var(--mg-label3)] hover:text-[var(--mg-label)]">← Воронка</Link></div>

      <div className={`${PANEL} mt-3 px-5 py-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[20px] font-semibold tracking-[-.3px]">{lead.name || `Сделка #${id}`}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px]">
              <span className={`rounded px-1.5 leading-[18px] ${lead.status_id === WON ? 'bg-[var(--mg-greenBg)] text-[var(--mg-green)]' : lead.status_id === LOST ? 'bg-[var(--mg-redBg)] text-[var(--mg-red)]' : 'bg-[var(--mg-fill2)] text-[var(--mg-label2)]'}`}>{stage}</span>
              {lossReason && <span className="text-[var(--mg-red)]">{lossReason}</span>}
              {tags.map(t => <span key={t} className="rounded border border-[var(--mg-separator)] px-1.5 leading-[18px] text-[var(--mg-label2)]">{t}</span>)}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[20px] font-semibold tabular-nums">{lead.price ? rub(lead.price) : '—'}</div>
            <div className="text-[12px] text-[var(--mg-label3)]">{names.get(lead.responsible_user_id) ?? 'ответственный не найден'}</div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {phones[0] && <CallButton phone={phones[0]} />}
          {inboxId && <Link href={`/crm/inbox?c=${inboxId}`} className={BTN}>Переписка</Link>}
          <Link href={`/crm/lead/${id}?tab=docs`} className={BTN}>Документы{docs ? ` (${docs.rows.length})` : ''}</Link>
          <a href={amoUrl} target="_blank" rel="noreferrer" className="ml-auto text-[12px] text-[var(--mg-label3)] hover:text-[var(--mg-blue)]">в amo ↗</a>
        </div>
      </div>

      <nav className="mt-4 flex gap-1 border-b border-[var(--mg-separator)]" aria-label="Разделы сделки">
        {TABS.map(t => (
          <Link key={t.id} href={`/crm/lead/${id}${t.id === 'main' ? '' : `?tab=${t.id}`}`} aria-current={tab === t.id ? 'page' : undefined}
            className={`-mb-px border-b-2 px-3 py-2 text-[13px] ${tab === t.id ? 'border-[var(--mg-label)] font-semibold' : 'border-transparent text-[var(--mg-label3)] hover:text-[var(--mg-label)]'}`}>
            {t.label}{t.id === 'tasks' && openTasks.length ? ` (${openTasks.length})` : t.id === 'docs' && docs ? ` (${docs.rows.length})` : ''}
          </Link>
        ))}
      </nav>

      {tab === 'main' && (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <section className={`${PANEL} px-5 py-4`}>
            <div className={SECT}>Клиент</div>
            {contacts.length === 0 && <p className="mt-2 text-[13px] text-[var(--mg-label3)]">Контакт не привязан.</p>}
            {contacts.map(c => (
              <div key={c.id} className="mt-2">
                <div className="font-medium">{c.name || 'Без имени'}</div>
                {phonesOf(c).map(p => <div key={p} className="tabular-nums text-[var(--mg-label2)]"><a href={`tel:+7${p}`} className="hover:underline">{formatPhone(p)}</a></div>)}
                {(c.custom_fields_values ?? []).filter(f => f.field_code !== 'PHONE').map(f => ({ n: f.field_name, t: cfText(f) })).filter(f => f.t).map(f => (
                  <div key={f.n} className="text-[12px] text-[var(--mg-label3)]">{f.n}: <span className="text-[var(--mg-label2)]">{f.t}</span></div>
                ))}
              </div>
            ))}
          </section>
          <section className={`${PANEL} px-5 py-4`}>
            <div className={SECT}>Сделка</div>
            <dl className="mt-2 grid grid-cols-[minmax(110px,40%)_1fr] gap-x-3 gap-y-1 text-[13px]">
              <dt className="text-[var(--mg-label3)]">Воронка</dt><dd>{pipe?.name ?? '—'}</dd>
              <dt className="text-[var(--mg-label3)]">Создана</dt><dd className="tabular-nums">{at(lead.created_at)}{lead.created_by ? ` · ${names.get(lead.created_by) ?? ''}` : ''}</dd>
              {lead.closed_at && <><dt className="text-[var(--mg-label3)]">Закрыта</dt><dd className="tabular-nums">{at(lead.closed_at)}</dd></>}
              <dt className="text-[var(--mg-label3)]">Ближайшая задача</dt>
              <dd className={lead.closest_task_at && lead.closest_task_at < now ? 'text-[var(--mg-red)]' : ''}>{lead.closest_task_at ? at(lead.closest_task_at) : 'нет'}</dd>
              {fields.map(f => <FieldRow key={f.name} name={f.name} text={f.text} />)}
            </dl>
          </section>
          {openTasks.length > 0 && (
            <section className={`${PANEL} px-5 py-4 md:col-span-2`}>
              <div className={SECT}>Открытые задачи</div>
              <TaskList tasks={openTasks.slice(0, 3)} names={names} now={now} />
            </section>
          )}
          {docs && docs.rows.length > 0 && (
            <section className={`${PANEL} px-5 py-4 md:col-span-2`}>
              <div className="flex items-center justify-between"><div className={SECT}>Документы</div><Link href={`/crm/lead/${id}?tab=docs`} className="text-[12px] text-[var(--mg-blue)] hover:underline">все →</Link></div>
              <DocList rows={docs.rows.slice(0, 4)} />
            </section>
          )}
        </div>
      )}

      {tab === 'feed' && (
        <section className={`${PANEL} mt-4 px-5 py-3`}>
          {notes === null ? <p className="py-2 text-[13px] text-[var(--mg-red)]">Ленту из amo загрузить не удалось. Обновите страницу.</p>
            : notes.length === 0 ? <p className="py-2 text-[13px] text-[var(--mg-label3)]">В сделке нет примечаний и звонков.</p>
              : <ol>{[...notes].sort((a, b) => b.created_at - a.created_at).map(n => <NoteRow key={n.id} n={n} who={names.get(n.created_by) ?? null} />)}</ol>}
          <p className="pb-1 pt-2 text-[11.5px] text-[var(--mg-label3)]">Примечания и звонки сделки из amo. Переписка с клиентом — во «Входящих».</p>
        </section>
      )}

      {tab === 'tasks' && (
        <section className={`${PANEL} mt-4 px-5 py-3`}>
          {tasks === null ? <p className="py-2 text-[13px] text-[var(--mg-red)]">Задачи из amo загрузить не удалось. Обновите страницу.</p>
            : tasks.length === 0 ? <p className="py-2 text-[13px] text-[var(--mg-label3)]">Задач нет.</p>
              : <TaskList tasks={[...openTasks, ...tasks.filter(t => t.is_completed).sort((a, b) => b.complete_till - a.complete_till)]} names={names} now={now} />}
          <p className="pb-1 pt-2 text-[11.5px] text-[var(--mg-label3)]">Задачи сделки ведутся в amo: здесь их видно, ставят и закрывают их там.</p>
        </section>
      )}

      {tab === 'docs' && docs && (
        <section className={`${PANEL} mt-4 px-5 py-3`}>
          {docs.errors.length > 0 && <p role="alert" className="py-1 text-[13px] text-[var(--mg-red)]">Загрузилось не всё — {docs.errors.join('; ')}.</p>}
          {docs.rows.length === 0
            ? <p className="py-2 text-[13px] text-[var(--mg-label3)]">По этой сделке документов пока нет. Документы находятся по номеру сделки amo и по телефону клиента.</p>
            : <DocList rows={docs.rows} />}
          <div className="flex flex-wrap gap-2 border-t border-[var(--mg-separator)] pb-1 pt-3">
            <a href="/calculator" target="_blank" rel="noreferrer" className={BTN}>Новый расчёт ↗</a>
            <a href="/kp" target="_blank" rel="noreferrer" className={BTN}>Новое КП ↗</a>
            <a href="/contracts" target="_blank" rel="noreferrer" className={BTN}>Новый договор ↗</a>
          </div>
        </section>
      )}
    </div>
  )
}

function FieldRow({ name, text }: { name: string; text: string }) {
  const url = /^https?:\/\//.test(text)
  return <><dt className="text-[var(--mg-label3)]">{name}</dt><dd className="min-w-0 break-words">{url ? <a href={text} target="_blank" rel="noreferrer" className="text-[var(--mg-blue)] hover:underline">{text.replace(/^https?:\/\//, '').slice(0, 40)}</a> : text}</dd></>
}

function TaskList({ tasks, names, now }: { tasks: Task[]; names: Map<number, string>; now: number }) {
  return (
    <ul className="mt-1">
      {tasks.map(t => (
        <li key={t.id} className="flex items-start gap-3 border-b border-[var(--mg-separator)] py-2 last:border-b-0">
          <span className={`mt-1 h-2 w-2 flex-none rounded-full ${t.is_completed ? 'bg-[var(--mg-green)]' : t.complete_till < now ? 'bg-[var(--mg-red)]' : 'bg-[var(--mg-label3)]'}`} />
          <div className="min-w-0 flex-1">
            <div className={t.is_completed ? 'text-[var(--mg-label3)] line-through' : ''}>{t.text || 'Задача'}</div>
            {t.result?.text && <div className="text-[12px] text-[var(--mg-label2)]">Итог: {t.result.text}</div>}
          </div>
          <div className="text-right text-[12px] tabular-nums text-[var(--mg-label3)]">
            <div className={!t.is_completed && t.complete_till < now ? 'text-[var(--mg-red)]' : ''}>{at(t.complete_till)}</div>
            <div>{names.get(t.responsible_user_id) ?? ''}</div>
          </div>
        </li>
      ))}
    </ul>
  )
}

function NoteRow({ n, who }: { n: Note; who: string | null }) {
  const call = n.note_type === 'call_in' || n.note_type === 'call_out'
  const p = n.params ?? {}
  const body = call
    ? `${p.phone ? formatPhone(p.phone) : ''}${p.duration != null ? ` · ${Math.floor(p.duration / 60)}:${String(p.duration % 60).padStart(2, '0')}` : ''}`
    : p.text || p.original_name || ''
  return (
    <li className="border-b border-[var(--mg-separator)] py-2.5 last:border-b-0">
      <div className="flex justify-between gap-3 text-[12px] text-[var(--mg-label3)]">
        <span>{n.note_type === 'common' ? 'Примечание' : NOTE_RU[n.note_type] ?? n.note_type}{who ? ` · ${who}` : ''}</span>
        <span className="tabular-nums">{at(n.created_at)}</span>
      </div>
      {body && <div className="mt-0.5 whitespace-pre-wrap break-words text-[13px]">{body}</div>}
      {call && p.link && <audio controls preload="none" src={p.link} className="mt-1 h-8 w-full max-w-[420px]" />}
    </li>
  )
}

function DocList({ rows }: { rows: import('@/lib/crm/documents').DocRow[] }) {
  return (
    <ul>
      {rows.map(r => (
        <li key={r.key} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-b border-[var(--mg-separator)] py-2 last:border-b-0">
          <div className="min-w-0 flex-1">
            <div className="font-medium">{r.title}</div>
            <div className="text-[12px] text-[var(--mg-label3)]">{KIND_RU[r.kind]} · {day(r.at)}{r.status ? ` · ${r.status}` : ''}{r.owner ? ` · ${r.owner}` : ''}</div>
          </div>
          <div className="tabular-nums">{r.amount ? rub(r.amount) : ''}</div>
          <div className="flex gap-3">
            {r.links.map(l => l.href.startsWith('/crm/')
              ? <Link key={l.href} href={l.href} className="text-[12.5px] text-[var(--mg-blue)] hover:underline">{l.label}</Link>
              : <a key={l.href} href={l.href} target="_blank" rel="noreferrer" className="text-[12.5px] text-[var(--mg-blue)] hover:underline">{l.label} ↗</a>)}
          </div>
        </li>
      ))}
    </ul>
  )
}

function Fail({ text, id }: { text: string; id: number }) {
  return (
    <div className="mx-auto max-w-[880px] px-4 py-5 md:px-6">
      <Link href="/crm/pipeline" className="text-[13px] text-[var(--mg-label3)]">← Воронка</Link>
      <p role="alert" className="mt-3 rounded-[8px] bg-[var(--mg-redBg)] px-3 py-2 text-[13px] text-[var(--mg-red)]">{text}. <Link href={`/crm/lead/${id}`} className="underline">Повторить</Link></p>
    </div>
  )
}
