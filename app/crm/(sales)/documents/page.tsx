import Link from 'next/link'
import { redirect } from 'next/navigation'
import { NextResponse } from 'next/server'
import { requireDealActor } from '@/lib/b2c/dealScope'
import { createServiceClient } from '@/lib/supabase-service'
import { formatPhone } from '@/lib/b2c/phoneKey'
import { DOC_TABS, KIND_RU, loadDocuments, rowsForTab, type DocTab } from '@/lib/crm/documents'

// CRM «Документы» (владелец 08.12): сметы, КП, счета, договоры, акты одним списком.
// Менеджер видит только свои — без переключателя. Владелец, РОП и финансы — все, и могут
// переключиться на свои. Документы открываются в новой вкладке: CRM остаётся открытой.
export const dynamic = 'force-dynamic'

type SP = { who?: string; tab?: string; q?: string }

const rub = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`
const day = (s: string) => new Date(s).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'Europe/Moscow' })
const CHIP = 'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[8px] px-2.5 text-[13px]'
const ON = 'bg-[var(--mg-tint)] text-[var(--mg-onTint)]'
const OFF = 'bg-[var(--mg-fill2)] text-[var(--mg-label2)] hover:bg-[var(--mg-fill)]'

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const actor = await requireDealActor()
  if (actor instanceof NextResponse) redirect('/crm/pipeline')
  const sp = await searchParams
  const canAll = actor.role !== 'manager'
  const who: 'all' | 'mine' = canAll && sp.who !== 'mine' ? 'all' : 'mine'
  const tab: DocTab = DOC_TABS.find(t => t.id === sp.tab)?.id ?? 'all'
  const q = (sp.q ?? '').trim().toLowerCase()

  // Service-role после проверки: менеджеру — только его документы, фильтр на стороне базы.
  const { rows, errors } = await loadDocuments(createServiceClient(), who === 'mine' ? actor.userId : null)
  const digits = q.replace(/\D/g, '')
  const found = q ? rows.filter(r => [r.title, r.client, r.owner].some(x => x?.toLowerCase().includes(q)) || (digits.length >= 3 && r.phone?.includes(digits))) : rows
  const shown = rowsForTab(found, tab)
  const counts = new Map(DOC_TABS.map(t => [t.id, rowsForTab(found, t.id).length]))

  const href = (p: Partial<SP>) => {
    const v = { who: who === 'mine' && canAll ? 'mine' : undefined, tab: tab === 'all' ? undefined : tab, q: sp.q || undefined, ...p }
    const u = new URLSearchParams()
    for (const [k, x] of Object.entries(v)) if (x) u.set(k, x)
    return `/crm/documents${u.size ? `?${u}` : ''}`
  }

  return (
    <div className="mx-auto max-w-[1080px] px-4 py-5 md:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-.3px]">Документы</h1>
          <p className="mt-0.5 text-[13px] text-[var(--mg-label3)]">
            Сметы, КП, счета, договоры и акты. {who === 'all' ? 'Все менеджеры.' : canAll ? 'Только ваши.' : 'Ваши документы.'}
          </p>
        </div>
        {canAll && (
          <div className="flex gap-1 rounded-[9px] bg-[var(--mg-fill2)] p-0.5" role="group" aria-label="Чьи документы">
            <Link href={href({ who: undefined })} aria-pressed={who === 'all'} className={`${CHIP} ${who === 'all' ? 'bg-[var(--mg-surface)] font-medium text-[var(--mg-label)] shadow-[var(--mg-shadowCard)]' : 'text-[var(--mg-label2)]'}`}>Все</Link>
            <Link href={href({ who: 'mine' })} aria-pressed={who === 'mine'} className={`${CHIP} ${who === 'mine' ? 'bg-[var(--mg-surface)] font-medium text-[var(--mg-label)] shadow-[var(--mg-shadowCard)]' : 'text-[var(--mg-label2)]'}`}>Мои</Link>
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-1.5">
        {DOC_TABS.map(t => (
          <Link key={t.id} href={href({ tab: t.id === 'all' ? undefined : t.id })} aria-current={tab === t.id ? 'page' : undefined} className={`${CHIP} ${tab === t.id ? ON : OFF}`}>
            {t.label}<span className="tabular-nums opacity-60">{counts.get(t.id) ?? 0}</span>
          </Link>
        ))}
        <form action="/crm/documents" className="ml-auto flex h-8 min-w-[220px] items-center gap-2 rounded-[9px] bg-[var(--mg-fill2)] px-2.5 text-[var(--mg-label3)]">
          {who === 'mine' && canAll && <input type="hidden" name="who" value="mine" />}
          {tab !== 'all' && <input type="hidden" name="tab" value={tab} />}
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden><circle cx="7" cy="7" r="5" /><path d="M11 11l3.5 3.5" /></svg>
          <input name="q" defaultValue={sp.q ?? ''} placeholder="Клиент, номер, телефон" className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--mg-label)] outline-none placeholder:text-[var(--mg-label3)]" />
        </form>
      </div>

      {errors.length > 0 && (
        <div role="alert" className="mt-3 rounded-[8px] bg-[var(--mg-redBg)] px-3 py-2 text-[13px] text-[var(--mg-red)]">
          Загрузилось не всё — {errors.join('; ')}. Обновите страницу.
        </div>
      )}

      <div className="mt-4 overflow-x-auto rounded-[14px] bg-[var(--mg-surface)] shadow-[var(--mg-shadowCard)]">
        <table className="w-full min-w-[760px] text-[13px]">
          <thead className="text-left text-[11px] font-semibold uppercase tracking-[.4px] text-[var(--mg-label3)]">
            <tr>
              <th className="px-4 py-2.5 font-semibold">Документ</th>
              <th className="px-2 py-2.5 font-semibold">Клиент</th>
              <th className="px-2 py-2.5 text-right font-semibold">Сумма</th>
              <th className="px-2 py-2.5 font-semibold">Статус</th>
              {who === 'all' && <th className="px-2 py-2.5 font-semibold">Менеджер</th>}
              <th className="px-2 py-2.5 font-semibold">Дата</th>
              <th className="px-4 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {shown.map(r => (
              <tr key={r.key} className="border-t border-[var(--mg-separator)] align-top">
                <td className="px-4 py-2">
                  <div className="font-medium">{r.title}</div>
                  {tab === 'all' && <div className="text-[11.5px] text-[var(--mg-label3)]">{KIND_RU[r.kind]}</div>}
                </td>
                <td className="px-2 py-2">
                  <div>{r.client || <span className="text-[var(--mg-label3)]">—</span>}</div>
                  {r.phone && <div className="text-[11.5px] tabular-nums text-[var(--mg-label3)]">{formatPhone(r.phone)}</div>}
                </td>
                <td className="px-2 py-2 text-right tabular-nums">{r.amount ? rub(r.amount) : '—'}</td>
                <td className="px-2 py-2 text-[var(--mg-label2)]">{r.status ?? '—'}</td>
                {who === 'all' && <td className="px-2 py-2">{r.owner ?? '—'}</td>}
                <td className="px-2 py-2 tabular-nums text-[var(--mg-label2)]">{day(r.at)}</td>
                <td className="px-4 py-2">
                  <div className="flex flex-wrap justify-end gap-x-3 gap-y-0.5">
                    {r.links.map(l => l.href.startsWith('/crm/')
                      ? <Link key={l.href} href={l.href} className="whitespace-nowrap text-[var(--mg-blue)] hover:underline">{l.label}</Link>
                      : <a key={l.href} href={l.href} target="_blank" rel="noreferrer" className="whitespace-nowrap text-[var(--mg-blue)] hover:underline">{l.label} ↗</a>)}
                  </div>
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-[var(--mg-label3)]">
                {q ? 'По этому запросу документов нет.' : who === 'mine' ? 'У вас пока нет документов этого вида.' : 'Документов этого вида пока нет.'}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11.5px] text-[var(--mg-label3)]">
        Счёт и акт печатаются по договору: сумма счёта — предоплата договора. Сметы — расчёты калькулятора и сметы сметчика.
      </p>
    </div>
  )
}
