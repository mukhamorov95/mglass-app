'use client'

// Б10: одно окно загрузки выписок — две зоны, ИП и ООО, в начале раздела.
// Главное правило: чей файл, решает номер счёта внутри него, а не зона, куда его
// бросили (21.10 выписку ООО загрузили под переключателем ИП — 105 строк легли не
// туда). Зона остаётся запасным ответом, и тогда это написано словами.
// Под каждой зоной — по какую дату выписка уже в базе: иначе не видно, что грузить.

import { useCallback, useEffect, useRef, useState } from 'react'
import { loadJson } from '@/lib/toast'

type Unit = 'ip' | 'ooo'
type Side = { unit: Unit; lastDate?: string | null; rows?: number; waiting?: number; error?: string }
type Summary = { ip: Side; ooo: Side }

const LABEL: Record<Unit, string> = { ip: 'ИП', ooo: 'ООО' }
const RUB = (n: number) => Math.round(n).toLocaleString('ru-RU') + ' ₽'
const DD = (s: string | null | undefined) =>
  s ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}` : null

const ACCEPT = '.xlsx,.xls,.txt,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/plain,text/csv'

type Done = { unit: Unit; text: string; warn: boolean; waiting: number } | null

export default function StatementUpload({ onLoaded, onGo }: {
  onLoaded?: (unit: Unit) => void
  onGo?: (tab: 'bank', unit: Unit) => void
}) {
  const [sum, setSum] = useState<Summary | null>(null)
  const [sumError, setSumError] = useState<string | null>(null)
  const [busy, setBusy] = useState<Unit | null>(null)
  const [step, setStep] = useState<string | null>(null)
  const [done, setDone] = useState<Done>(null)
  const [err, setErr] = useState<string | null>(null)

  const loadSummary = useCallback(() => {
    loadJson<{ summary: Summary }>('/api/accounting/bank?summary=1').then(res => {
      if (res.error !== null) { setSumError(res.error); return }
      setSumError(null); setSum(res.data.summary)
    })
  }, [])
  useEffect(loadSummary, [loadSummary])

  // Оплаты заказов по уверенным совпадениям — пачками, пока сервер говорит «ещё».
  async function autoPay(unit: Unit): Promise<string> {
    let applied = 0, failed = 0
    for (let i = 0; i < 10; i++) {
      const r = await fetch('/api/accounting/bank/auto', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ unit }),
      }).catch(() => null)
      const j = r ? await r.json().catch(() => ({})) : {}
      if (!r?.ok) return ` · ⚠️ оплаты не проставлены: ${j.error ?? (r ? `ошибка ${r.status}` : 'сервер не ответил')}`
      applied += j.applied?.length ?? 0
      failed += j.failed?.length ?? 0
      if (!j.more) break
    }
    return applied || failed
      ? ` · оплата заказа проставлена по ${applied} строкам${failed ? `, не вышло по ${failed}` : ''}`
      : ''
  }

  async function upload(file: File, zone: Unit) {
    setErr(null); setDone(null); setBusy(zone); setStep('Читаю выписку…')
    try {
      const body = new FormData()
      body.append('file', file)
      body.append('unit', zone)
      body.append('detect', '1')
      // Канал до сервера после простоя просыпается секунды (прокси в РФ): 504 или обрыв —
      // повторяем один раз. Повторная загрузка дублей не создаёт.
      let r = await fetch('/api/accounting/bank', { method: 'POST', body }).catch(() => null)
      if (!r || r.status === 504 || r.status === 502) {
        setStep('Сервер отвечает медленно — повторяю…')
        r = await fetch('/api/accounting/bank', { method: 'POST', body }).catch(() => null)
      }
      const j = r ? await r.json().catch(() => ({})) : {}
      if (!r || !r.ok) {
        setErr(r ? (j.error ?? `Не разобралось (${r.status})`) : 'Сервер не ответил — проверьте связь')
        return
      }
      const unit: Unit = j.unit === 'ooo' ? 'ooo' : 'ip'
      const fmt = j.format === '1c' ? '1С-обмен' : /\.xlsx?$/i.test(file.name) ? 'Лист Excel' : 'CSV'
      const where = j.unitFromFile
        ? `${LABEL[unit]}${j.unitAccount ? ` · счёт ${j.unitAccount}` : ''}`
        : `${LABEL[unit]} — в файле номера нашего счёта нет, положил туда, куда бросили; проверьте`
      let text = `${fmt} → ${where}. `
      if (j.empty) {
        text += `Движений за период нет${j.reconcile?.closing != null ? ` · остаток на счёте ${RUB(j.reconcile.closing)}` : ''}`
      } else {
        text += `Строк ${j.parsed}, новых ${j.added}, уже было ${j.duplicates}`
        const rec = j.reconcile
        if (rec) {
          text += rec.ok
            ? ` · сошлось с итогами банка (приход ${RUB(rec.bankIn)}, расход ${RUB(rec.bankOut)})`
            : ` · ⚠️ расходится с банком: у нас приход ${RUB(rec.parsedIn)}/расход ${RUB(rec.parsedOut)}, банк ${RUB(rec.bankIn)}/${RUB(rec.bankOut)}`
        }
        setStep('Проставляю оплаты по счетам…')
        text += await autoPay(unit)
      }
      const warn = !j.unitFromFile || (j.reconcile ? !j.reconcile.ok : false) || text.includes('⚠️')
      setDone({ unit, text, warn, waiting: Number(j.added ?? 0) })
      onLoaded?.(unit)
      loadSummary()
    } finally { setBusy(null); setStep(null) }
  }

  return (
    <div className="bg-white rounded-xl border border-[#e4e4e0] p-4">
      <p className="text-[14px] text-[#111110] font-semibold">Загрузить выписку из банка</p>
      <p className="text-[12px] text-[#9a9a95] mt-0.5">
        Перетащите файл в нужную половину или нажмите на неё. Лист Excel (.xlsx), 1С-обмен (.txt) или CSV.
        Повторная загрузка того же периода дубли не создаст, а чей это счёт — приложение определит по самому файлу.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
        {(['ip', 'ooo'] as const).map(u => (
          <Zone key={u} unit={u} side={sum?.[u] ?? null} sumError={sumError}
            busy={busy === u} step={busy === u ? step : null} onFile={f => upload(f, u)} />
        ))}
      </div>

      {err && <p className="text-[12px] text-red-600 mt-3">{err}</p>}
      {done && (
        <div className={`mt-3 px-3 py-2 rounded-lg text-[12px] ${done.warn ? 'bg-amber-50 text-amber-900 border border-amber-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'}`}>
          {done.text}
          {onGo && done.waiting > 0 && (
            <button onClick={() => onGo('bank', done.unit)} className="ml-2 underline font-medium">
              разнести по фондам
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function Zone({ unit, side, sumError, busy, step, onFile }: {
  unit: Unit; side: Side | null; sumError: string | null
  busy: boolean; step: string | null; onFile: (f: File) => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  // Пусто у юнита — это «ни одной строки», а не ноль среди цифр: разные вещи.
  const line = sumError ? `что загружено — не прочитать (${sumError})`
    : !side ? 'смотрю, что уже загружено…'
    : side.error ? `что загружено — не прочитать (${side.error})`
    : !side.rows ? 'выписки ещё не было ни одной'
    : `в базе по ${DD(side.lastDate)} · строк ${side.rows}${side.waiting ? ` · ждут разнесения ${side.waiting}` : ''}`

  return (
    <div
      onDragOver={e => { e.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={e => {
        e.preventDefault(); setOver(false)
        const f = e.dataTransfer.files?.[0]
        if (f && !busy) onFile(f)
      }}
      onClick={() => !busy && ref.current?.click()}
      className={`rounded-xl border-2 border-dashed px-4 py-5 text-center cursor-pointer transition-colors ${
        over ? 'border-[#111110] bg-[#f5f5f3]' : busy ? 'border-[#e4e4e0] bg-[#faf9f7] cursor-wait' : 'border-[#e4e4e0] hover:border-[#9a9a95]'
      }`}>
      <input ref={ref} type="file" accept={ACCEPT} className="hidden" disabled={busy}
        onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = '' }} />
      <p className="text-[15px] font-semibold text-[#111110]">{LABEL[unit]}</p>
      <p className="text-[12px] text-[#6b6b66] mt-1">{busy ? (step ?? 'Загружаю…') : 'Перетащите файл или нажмите'}</p>
      <p className="text-[11px] text-[#9a9a95] mt-1">{line}</p>
    </div>
  )
}
