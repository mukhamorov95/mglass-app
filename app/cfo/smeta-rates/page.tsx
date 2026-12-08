'use client'

import { useEffect, useState } from 'react'

// Справочник сметчика (docs/smetchik/PLAN.md, этап 2): налоги, проценты чека, сдельная розницы,
// цели маржи по ИП и ООО. Ядро lib/smeta читает эти ставки; калькуляторы перейдут на него на
// этапах 3–4 — до тех пор правка здесь цену клиента не меняет.

type Row = {
  entity: 'ip' | 'ooo'; key: string; label: string; unit: string; base: string; value: number; sort: number
  source: string | null; review: string | null; updated_at: string | null; updated_by: string | null
}
type Summary = Record<'ip' | 'ooo', { checkTaxPct: number; percentsPct: number; missing: string[] }>
type Status = { kind: 'saved' | 'error'; text: string }

const ENTITY: Record<'ip' | 'ooo', { title: string; note: string }> = {
  ip: { title: 'Розница — ИП', note: 'НДС 5% без вычетов и УСН с нового рубля. Стекло от ООО — затрата с НДС 22%.' },
  ooo: { title: 'Опт — ООО', note: 'НДС 22%: исходящий минус входящий по стеклу, закалке и подрядным услугам.' },
}
const BASE: Record<string, string> = { rub: '₽', check: '% чека с НДС', revenue_ex_vat: '% выручки без НДС', cost: '% переменных изделий', ratio: 'доля' }

const fmtWhen = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''
const id = (r: Pick<Row, 'entity' | 'key'>) => `${r.entity}:${r.key}`

export default function SmetaRatesPage() {
  const [rows, setRows] = useState<Row[]>([])
  const [summary, setSummary] = useState<Summary | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<Record<string, Status>>({})
  const [saving, setSaving] = useState<string | null>(null)

  // Состояние меняется в колбэке ответа, а не в теле эффекта.
  function load() {
    return fetch('/api/cfo/smeta-rates', { cache: 'no-store' })
      .then(async res => ({ res, json: await res.json().catch(() => ({})) }))
      .then(({ res, json }) => {
        if (!res.ok) setLoadError(json.error ?? `Ошибка ${res.status}`)
        else {
          setRows((json.rows as Row[]).map(r => ({ ...r, value: Number(r.value) })))
          setSummary(json.summary as Summary)
        }
      })
      .catch(e => setLoadError(e instanceof Error ? e.message : 'Справочник не прочитан'))
      .finally(() => setLoading(false))
  }
  useEffect(() => { load() }, [])

  async function save(r: Row) {
    const k = id(r)
    setSaving(k)
    const res = await fetch('/api/cfo/smeta-rates', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entity: r.entity, key: r.key, value: draft[k] }),
    })
    const json = await res.json().catch(() => ({}))
    setSaving(null)
    if (!res.ok) { setStatus(s => ({ ...s, [k]: { kind: 'error', text: `Не сохранено: ${json.error ?? res.status}` } })); return }
    setDraft(d => { const n = { ...d }; delete n[k]; return n })
    setStatus(s => ({ ...s, [k]: { kind: 'saved', text: 'Сохранено' } }))
    await load()
  }

  if (loading) return <div className="min-h-screen flex items-center justify-center text-[13px] text-[#9a9a95]">Загрузка…</div>

  return (
    <div className="min-h-screen bg-[#f5f5f3] pb-20">
      <div className="bg-white border-b border-[#e4e4e0] px-5 pt-6 pb-4">
        <h1 className="text-[20px] font-bold text-[#111110] tracking-tight">Ставки сметчика</h1>
        <p className="text-[12px] text-[#9a9a95] mt-0.5 max-w-[720px]">
          Цена = себестоимость / (1 − налоги − проценты от чека − маржа). Маржа — от выручки без НДС после всех
          переменных. Калькуляторы пока считают по-старому: эти ставки начнут менять цену после перехода на ядро.
        </p>
      </div>

      <div className="px-4 sm:px-5 pt-4 max-w-[820px] space-y-6">
        {loadError && <p className="text-[12px] text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{loadError}</p>}
        {(['ip', 'ooo'] as const).map(e => {
          const list = rows.filter(r => r.entity === e)
          const sm = summary?.[e]
          return (
            <section key={e}>
              <h2 className="text-[14px] font-semibold text-[#111110]">{ENTITY[e].title}</h2>
              <p className="text-[11px] text-[#9a9a95]">{ENTITY[e].note}</p>
              {sm && (
                <p className="text-[12px] text-[#111110] mt-1">
                  Налог с чека {sm.checkTaxPct.toLocaleString('ru-RU')}% · проценты от чека {sm.percentsPct.toLocaleString('ru-RU')}%
                  {sm.missing.length > 0 && <span className="text-amber-700"> · нет в справочнике: {sm.missing.join(', ')} — берутся заводские</span>}
                </p>
              )}
              <div className="bg-white rounded-xl border border-[#e4e4e0] divide-y divide-[#f0f0ee] mt-2">
                {list.map(r => {
                  const k = id(r)
                  const shown = draft[k] ?? String(r.value)
                  const dirty = draft[k] !== undefined && Number(draft[k].replace(',', '.')) !== r.value
                  const st = status[k]
                  return (
                    <div key={k} className="px-4 py-2.5">
                      <div className="flex items-center gap-3">
                        <div className="flex-1 min-w-0">
                          <p className="text-[13px] text-[#111110]">{r.label}</p>
                          <p className="text-[11px] text-[#9a9a95]">
                            {BASE[r.base] ?? r.unit}{r.source ? ` · ${r.source}` : ''}
                            {r.updated_by ? ` · изменено ${fmtWhen(r.updated_at)} — ${r.updated_by}` : ''}
                          </p>
                          {r.review && <p className="text-[11px] text-amber-700">{r.review}</p>}
                        </div>
                        <input inputMode="decimal" value={shown}
                          onChange={ev => { const v = ev.target.value; setDraft(d => ({ ...d, [k]: v })); setStatus(s => { const n = { ...s }; delete n[k]; return n }) }}
                          onKeyDown={ev => { if (ev.key === 'Enter' && dirty) save(r) }}
                          className="w-24 bg-[#f8f8f7] border border-[#e4e4e0] rounded-lg px-3 py-1.5 text-[13px] font-mono text-right outline-none focus:border-[#111110]" />
                        <button onClick={() => save(r)} disabled={!dirty || saving === k}
                          className="w-24 text-[12px] font-medium rounded-lg px-3 py-1.5 bg-[#111110] text-white disabled:bg-[#e4e4e0] disabled:text-[#9a9a95]">
                          {saving === k ? 'Сохраняю…' : 'Сохранить'}
                        </button>
                      </div>
                      {dirty && !st && <p className="text-[11px] text-amber-700 mt-1">Не сохранено: было {r.value.toLocaleString('ru-RU')}</p>}
                      {st && <p className={`text-[11px] mt-1 ${st.kind === 'saved' ? 'text-emerald-700' : 'text-red-600'}`}>{st.text}</p>}
                    </div>
                  )
                })}
                {!list.length && !loadError && <p className="px-4 py-3 text-[12px] text-[#9a9a95]">Справочник пуст — миграция 20261211_smeta_rates ещё не применена.</p>}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
