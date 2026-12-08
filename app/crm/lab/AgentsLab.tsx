'use client'

import { useEffect, useState } from 'react'
import { loadJson } from '@/lib/toast'
import { EASE } from '@/lib/design/tokens'
import { IconAlert, IconX, Spark } from './kit'

// Прототип «Командный центр ИИ» (08.12, референсы — реестры агентов с доверием, согласованиями и журналом).
// Настоящие данные: агенты из agent_settings/agent_logs, автоматизации из cron_runs. Полномочия — по коду
// агентов (что читают и куда пишут). ИИ-руководители ещё не созданы — карточки помечены «не подключён».
// Ничего не включает и не выключает: кнопки управления не активны.

type Agent = { agent_key: string; name: string; description: string | null; enabled: boolean; last_run_at: string | null; total_runs: number | null; is_running: boolean | null; last_action_text: string | null }
type Log = { id: number; agent_key: string; level: string | null; message: string | null; summary: string | null; error: string | null; ran_at: string }
type Cron = { job: string; last_started_at: string | null; last_ok_at: string | null; last_error: string | null; last_error_at: string | null; last_ms: number | null }
type Data = { agents: Agent[]; logs: Log[]; crons: Cron[] }

// Из кода app/api/cron/agent-*/route.ts и vercel.json (время — МСК).
const ROLE: Record<string, { role: string; when: string; reads: string[]; does: string; never: string }> = {
  analyst: { role: 'Аналитик B2B', when: 'ежедневно 11:00', reads: ['просчёты', 'заказы'], does: 'присылает сводку в Telegram', never: 'данные не меняет' },
  catalog: { role: 'Наполнитель каталога', when: 'ежедневно 11:30', reads: ['прайс стекла', 'материалы', 'услуги'], does: 'предлагает позиции', never: 'в каталог — только после вашего одобрения' },
  production: { role: 'Наблюдатель цеха', when: 'ежедневно 10:00', reads: ['заказы'], does: 'присылает сводку в Telegram', never: 'данные не меняет' },
  ceo: { role: 'Сводка руководителя', when: 'ежедневно 11:00', reads: ['просчёты', 'заказы', 'задачи цеха', 'журнал агентов'], does: 'присылает сводку в Telegram', never: 'данные не меняет' },
  revenue: { role: 'Догонялка', when: 'ежедневно 12:00', reads: ['настройки'], does: 'готовит черновики напоминаний', never: 'клиентам не пишет — отправляет менеджер' },
}
const JOB: Record<string, string> = {
  'crm-assign': 'Распределение клиентов', 'crm-amo-link': 'Сверка клиентов с amo', 'crm-project': 'Проекция CRM', 'lead-distribution': 'Распределение заявок (тень)',
  'pbx-calls-sync': 'Звонки из АТС', 'avito-glasmen-sync': 'Авито GLASMEN', 'avito-stats': 'Статистика Авито', 'margin-book-sync': 'Книга маржи',
  'manager-stats-sync': 'Статистика менеджеров', 'sales-sheet-sync': 'Таблица продаж', 'money-integrity': 'Проверка денег', 'gcal-installations': 'Монтажи из календаря',
  'morning-briefing': 'Утренняя сводка', 'payments-reconcile': 'Сверка оплат', backup: 'Резервная копия', 'live-health': 'Здоровье интеграций',
  'sales-ledger-check': 'Проверка книги продаж', 'ai-recommendations': 'ИИ-рекомендации', 'process-queue': 'Очередь задач',
}
const HEADS = [
  { n: 'ИИ — руководитель продаж', kpi: ['скорость ответа', 'конверсия по зонам', 'сделки без шага'], may: ['читать воронку и переписку', 'предлагать шаг менеджеру'], ask: ['писать клиенту', 'менять этап'] },
  { n: 'ИИ — финансовый директор', kpi: ['ДДС к плану', 'маржа по заказам', 'дебиторка'], may: ['читать раздел CFO'], ask: ['любые платежи', 'правки книги'] },
  { n: 'ИИ — руководитель производства', kpi: ['загрузка цеха', 'сроки', 'брак и переделки'], may: ['читать заказы и этапы цеха'], ask: ['менять сроки', 'двигать этапы'] },
  { n: 'ИИ — руководитель реализации', kpi: ['монтажи в срок', 'отгрузки', 'рекламации'], may: ['читать монтажи и отгрузки'], ask: ['переносить выезды', 'писать клиенту'] },
]

const DAY = 86_400_000
const ago = (iso: string | null, now: number) => {
  if (!iso) return 'никогда'
  const m = Math.round((now - Date.parse(iso)) / 60_000)
  if (m < 60) return `${m} мин назад`
  if (m < 1440) return `${Math.round(m / 60)} ч назад`
  return `${Math.round(m / 1440)} дн. назад`
}
function cronState(c: Cron, now: number): 'error' | 'stale' | 'ok' {
  const ok = c.last_ok_at ? Date.parse(c.last_ok_at) : 0
  const er = c.last_error_at ? Date.parse(c.last_error_at) : 0
  if (er > ok) return 'error'
  if (!c.last_started_at || now - Date.parse(c.last_started_at) > 2 * DAY) return 'stale'
  return 'ok'
}
const DOT = { ok: 'var(--mg-green)', error: 'var(--mg-red)', stale: 'var(--mg-orange)' }

export default function AgentsLab({ calm, now }: { calm: boolean; now: number }) {
  const [data, setData] = useState<Data | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [open, setOpen] = useState<Agent | null>(null)
  useEffect(() => {
    loadJson<Data>('/api/crm/lab/agents', { cache: 'no-store' }).then(r => { if (r.error !== null) setErr(r.error); else setData(r.data) })
  }, [])
  const card = calm ? 'rounded-[10px] border border-[var(--mg-separator)] bg-[var(--mg-surface)]' : 'rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)]'
  if (err) return <p className="m-6 text-[var(--mg-red)]">{err}</p>
  if (!data) return <p className="m-6 text-[var(--mg-label3)]">Загружаю агентов…</p>

  const agents = [...data.agents].sort((a, b) => Number(b.enabled) - Number(a.enabled) || (b.last_run_at ?? '').localeCompare(a.last_run_at ?? ''))
  const week = data.logs.filter(l => now - Date.parse(l.ran_at) < 7 * DAY)
  const errs7 = (k: string) => week.filter(l => l.agent_key === k && l.level === 'error').length
  const crons = [...data.crons].map(c => ({ ...c, st: cronState(c, now) })).sort((a, b) => (a.st === b.st ? 0 : a.st === 'error' ? -1 : b.st === 'error' ? 1 : a.st === 'stale' ? -1 : 1))
  const bad = crons.filter(c => c.st !== 'ok')

  return (
    <div className="mg-scroll min-h-0 flex-1 overflow-y-auto px-6 py-5">
      <div className="flex items-end gap-3">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-.3px]">Командный центр ИИ</h1>
          <p className="text-[13px] text-[var(--mg-label2)]">Кто из агентов работает, что им можно и что требует вашего внимания</p>
        </div>
        <div className="flex-1" />
        <button disabled title="В прототипе не выключает — управление в /admin/agents" className="flex h-8 items-center gap-1.5 rounded-[8px] border border-[var(--mg-red)]/40 px-3 text-[12px] font-medium text-[var(--mg-red)] opacity-60">Стоп-кран: выключить всех</button>
      </div>

      <div className="mt-4 grid grid-cols-4 gap-3">
        <Kpi cls={card} label="Агентов включено" value={`${agents.filter(a => a.enabled).length} из ${agents.length}`} sub="таблица agent_settings" />
        <Kpi cls={card} label="Автоматизаций в норме" value={`${crons.length - bad.length} из ${crons.length}`} sub={bad.length ? `${bad.length} требуют внимания` : 'все отработали'} tone={bad.length ? 'var(--mg-orange)' : 'var(--mg-green)'} />
        <Kpi cls={card} label="Записей в журнале агентов, 7 дн." value={String(week.length)} sub={`ошибок ${week.filter(l => l.level === 'error').length}`} />
        <Kpi cls={card} label="Ждут вашего согласования" value="—" sub="очередь согласований ещё не создана" />
      </div>

      <div className="mt-5 grid grid-cols-[1fr_360px] gap-4">
        <section className={`${card} overflow-hidden`}>
          <h2 className="flex items-center gap-2 border-b border-[var(--mg-separator)] px-4 py-2.5 text-[13px] font-semibold">ИИ-сотрудники <span className="rounded-full bg-[var(--mg-fill2)] px-2 text-[11px] font-normal text-[var(--mg-label2)]">{agents.length}</span></h2>
          <table className="w-full text-left text-[12px]">
            <thead className="text-[11px] text-[var(--mg-label2)]"><tr className="[&>th]:px-4 [&>th]:py-2 [&>th]:font-medium"><th>Агент</th><th>Статус</th><th>Когда</th><th>Последний прогон</th><th className="text-right">Прогонов</th><th className="text-right">Ошибок 7 дн.</th></tr></thead>
            <tbody>
              {agents.map(a => {
                const r = ROLE[a.agent_key]
                return (
                  <tr key={a.agent_key} onClick={() => setOpen(a)} className="cursor-pointer border-t border-[var(--mg-separator)] hover:bg-[var(--mg-fill2)] [&>td]:px-4 [&>td]:py-2.5">
                    <td><div className="flex items-center gap-2.5"><Avatar name={a.name} on={a.enabled} /><div className="min-w-0"><div className="font-medium">{a.name}</div><div className="truncate text-[11px] text-[var(--mg-label2)]">{r?.role ?? a.description ?? '—'}</div></div></div></td>
                    <td><Pill on={a.enabled} running={!!a.is_running} /></td>
                    <td className="text-[var(--mg-label2)]">{r?.when ?? '—'}</td>
                    <td className="max-w-[260px]"><div>{ago(a.last_run_at, now)}</div><div className="truncate text-[11px] text-[var(--mg-label3)]">{a.last_action_text ?? '—'}</div></td>
                    <td className="text-right tabular-nums">{a.total_runs ?? 0}</td>
                    <td className="text-right tabular-nums" style={{ color: errs7(a.agent_key) ? 'var(--mg-red)' : undefined }}>{errs7(a.agent_key)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>

        <section className={`${card} overflow-hidden`}>
          <h2 className="flex items-center gap-2 border-b border-[var(--mg-separator)] px-4 py-2.5 text-[13px] font-semibold"><span style={{ color: bad.length ? 'var(--mg-orange)' : 'var(--mg-green)' }}><IconAlert /></span>Требует внимания</h2>
          {bad.length === 0 && <p className="px-4 py-3 text-[12px] text-[var(--mg-label2)]">Все автоматизации отработали.</p>}
          {bad.map(c => (
            <div key={c.job} className="border-b border-[var(--mg-separator)] px-4 py-2.5 last:border-0">
              <div className="flex items-center gap-2 text-[12px] font-medium"><span className="h-2 w-2 rounded-full" style={{ background: DOT[c.st] }} />{JOB[c.job] ?? c.job}<span className="ml-auto text-[11px] font-normal text-[var(--mg-label3)]">{c.st === 'error' ? `ошибка ${ago(c.last_error_at, now)}` : `не запускалась ${ago(c.last_started_at, now)}`}</span></div>
              {c.st === 'error' && c.last_error && <p className="mt-0.5 line-clamp-2 pl-4 text-[11px] text-[var(--mg-label2)]">{c.last_error.replace(/<[^>]+>/g, ' ').slice(0, 160)}</p>}
            </div>
          ))}
          <h3 className="border-t border-[var(--mg-separator)] px-4 pb-1 pt-2.5 text-[11px] font-medium text-[var(--mg-label2)]">Все автоматизации</h3>
          <div className="grid grid-cols-2 gap-x-3 px-4 pb-3">
            {crons.filter(c => c.st === 'ok').map(c => (
              <div key={c.job} className="flex items-center gap-1.5 py-1 text-[11px]"><span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: DOT.ok }} /><span className="truncate">{JOB[c.job] ?? c.job}</span><span className="ml-auto shrink-0 text-[var(--mg-label3)]">{ago(c.last_ok_at, now).replace(' назад', '')}</span></div>
            ))}
          </div>
        </section>
      </div>

      <h2 className="mb-2 mt-6 flex items-center gap-2 text-[13px] font-semibold"><Spark s={14} />ИИ-руководители <span className="rounded-full bg-[var(--mg-fill2)] px-2 text-[11px] font-normal text-[var(--mg-label2)]">план · не подключены</span></h2>
      <div className="grid grid-cols-4 gap-3">
        {HEADS.map(h => (
          <div key={h.n} className={`${card} p-3.5`}>
            <div className="flex items-start gap-2"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--mg-fill2)]"><Spark s={15} /></span><div className="min-w-0 text-[13px] font-semibold leading-[17px]">{h.n}</div></div>
            <div className="mt-3 text-[11px] text-[var(--mg-label2)]">Доверие</div>
            <div className="mt-1 h-1.5 rounded-full bg-[var(--mg-fill2)]" />
            <div className="mt-0.5 text-[10px] text-[var(--mg-label3)]">появится после первых решений</div>
            <Chips title="KPI" items={h.kpi} />
            <Chips title="Можно сам" items={h.may} tone="var(--mg-green)" />
            <Chips title="Только с вашего «да»" items={h.ask} tone="var(--mg-orange)" />
          </div>
        ))}
      </div>
      <p className="mt-4 text-[11px] text-[var(--mg-label3)]">Прототип. Агенты, их прогоны и автоматизации — настоящие (только чтение). Полномочия агентов выписаны из их кода. ИИ-руководителей, очереди согласований и кнопок управления пока нет.</p>

      {open && <AgentDrawer a={open} logs={data.logs.filter(l => l.agent_key === open.agent_key)} now={now} onClose={() => setOpen(null)} />}
    </div>
  )
}

function Kpi({ cls, label, value, sub, tone }: { cls: string; label: string; value: string; sub: string; tone?: string }) {
  return <div className={`${cls} px-4 py-3`}><div className="text-[11px] text-[var(--mg-label2)]">{label}</div><div className="mt-1 text-[22px] font-semibold tabular-nums tracking-[-.3px]" style={{ color: tone }}>{value}</div><div className="text-[11px] text-[var(--mg-label3)]">{sub}</div></div>
}
function Pill({ on, running }: { on: boolean; running: boolean }) {
  const [t, c] = running ? ['Работает', 'var(--mg-blue)'] : on ? ['Включён', 'var(--mg-green)'] : ['Выключен', 'var(--mg-label3)']
  return <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ color: c, background: `color-mix(in srgb, ${c} 12%, transparent)` }}><span className="h-1.5 w-1.5 rounded-full" style={{ background: c }} />{t}</span>
}
function Avatar({ name, on }: { name: string; on: boolean }) {
  return <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${on ? 'bg-[var(--mg-tint)] text-[var(--mg-onTint)]' : 'bg-[var(--mg-fill2)] text-[var(--mg-label2)]'}`}>{name.slice(0, 1).toUpperCase()}</span>
}
function Chips({ title, items, tone }: { title: string; items: string[]; tone?: string }) {
  return <div className="mt-2.5"><div className="text-[10px] font-medium uppercase tracking-[.4px] text-[var(--mg-label3)]">{title}</div><div className="mt-1 flex flex-wrap gap-1">{items.map(i => <span key={i} className="rounded-[5px] px-1.5 py-px text-[11px]" style={{ background: tone ? `color-mix(in srgb, ${tone} 12%, transparent)` : 'var(--mg-fill2)', color: tone ?? 'var(--mg-label2)' }}>{i}</span>)}</div></div>
}

function AgentDrawer({ a, logs, now, onClose }: { a: Agent; logs: Log[]; now: number; onClose: () => void }) {
  const r = ROLE[a.agent_key]
  return (
    <div className="absolute inset-0 z-30">
      <div onClick={onClose} className="absolute inset-0 bg-[var(--mg-scrim)]" />
      <aside className="absolute bottom-3 right-3 top-3 flex w-[460px] flex-col overflow-hidden rounded-[16px] bg-[var(--mg-bg)] shadow-[var(--mg-shadowSheet)]" style={{ animation: `mgSlide .35s ${EASE}` }}>
        <header className="flex items-center gap-2.5 border-b border-[var(--mg-separator)] px-4 py-3">
          <Avatar name={a.name} on={a.enabled} />
          <div className="min-w-0"><div className="text-[15px] font-semibold">{a.name}</div><div className="text-[12px] text-[var(--mg-label2)]">{r?.role ?? '—'}</div></div>
          <div className="flex-1" /><Pill on={a.enabled} running={!!a.is_running} />
          <button onClick={onClose} aria-label="Закрыть" className="grid h-7 w-7 place-items-center rounded-[7px] text-[var(--mg-label2)] hover:bg-[var(--mg-fill2)]"><IconX /></button>
        </header>
        <div className="mg-scroll flex-1 overflow-y-auto px-4 py-3 text-[12px]">
          {a.description && <p className="mb-3 text-[var(--mg-label2)]">{a.description}</p>}
          {r && (
            <div className="mb-4 grid grid-cols-[110px_1fr] gap-y-2">
              <span className="text-[var(--mg-label2)]">Расписание</span><span>{r.when}</span>
              <span className="text-[var(--mg-label2)]">Читает</span><span className="flex flex-wrap gap-1">{r.reads.map(x => <span key={x} className="rounded-[5px] bg-[var(--mg-fill2)] px-1.5">{x}</span>)}</span>
              <span className="text-[var(--mg-label2)]">Делает</span><span>{r.does}</span>
              <span className="text-[var(--mg-label2)]">Граница</span><span className="text-[var(--mg-green)]">{r.never}</span>
            </div>
          )}
          <h3 className="mb-2 text-[11px] font-medium text-[var(--mg-label2)]">Журнал за 14 дней</h3>
          {logs.length === 0 && <p className="text-[var(--mg-label3)]">Записей нет{a.enabled ? '' : ' — агент выключен'}.</p>}
          <ol className="relative ml-1.5 border-l border-[var(--mg-separator)]">
            {logs.slice(0, 40).map(l => (
              <li key={l.id} className="relative pb-2.5 pl-3.5">
                <span className="absolute -left-[4px] top-1.5 h-[7px] w-[7px] rounded-full" style={{ background: l.level === 'error' ? 'var(--mg-red)' : l.level === 'warn' ? 'var(--mg-orange)' : 'var(--mg-label3)' }} />
                <div className="line-clamp-3">{l.message ?? l.summary ?? l.error ?? '—'}</div>
                <div className="text-[11px] text-[var(--mg-label3)]">{ago(l.ran_at, now)}</div>
              </li>
            ))}
          </ol>
        </div>
        <footer className="flex gap-2 border-t border-[var(--mg-separator)] px-4 py-3">
          <button disabled className="h-8 flex-1 rounded-[8px] bg-[var(--mg-fill2)] text-[12px] text-[var(--mg-label3)]">{a.enabled ? 'Выключить' : 'Включить'}</button>
          <button disabled className="h-8 flex-1 rounded-[8px] bg-[var(--mg-fill2)] text-[12px] text-[var(--mg-label3)]">Запустить сейчас</button>
          <span className="self-center text-[10px] text-[var(--mg-label3)]">прототип</span>
        </footer>
      </aside>
    </div>
  )
}
