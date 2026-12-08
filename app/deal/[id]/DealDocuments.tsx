'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'

// Меню «Документы» карточки сделки: КП → Договор → Счёт → Акт одной лентой.
// Только навигация и статусы. Сами документы делаются прежними экранами и прежней
// логикой: КП — /kp (prefill из расчётов), договор — /contracts (applyKp делит сумму
// на изготовление/монтаж/доставку/подъём), счёт и акт — вкладки печати договора,
// счета с оплатами — вкладка «Деньги». Здесь ничего не пересчитывается.

import { documentSteps, newContractHref, type DocKp, type DocContract, type DocInvoice, type DocMoney, type DocStep, type StepState } from '@/lib/b2c/dealDocuments'

export { newContractHref }

const DOT: Record<StepState, string> = {
  done: 'bg-[#1f7a3f] text-white border-[#1f7a3f]',
  progress: 'bg-[#fdf3e1] text-[#a15c07] border-[#e8b86a]',
  todo: 'bg-white text-[#111110] border-[#111110]',
  none: 'bg-white text-[#c4c4be] border-[#e4e4e0]',
}
const A = 'text-[12px] text-[#1f5fbf] hover:underline whitespace-nowrap'
const PRI = 'text-[12px] font-semibold px-3 py-1.5 rounded-lg bg-[#111110] text-white hover:bg-[#2a2a28] whitespace-nowrap disabled:opacity-40'
const SEC = 'text-[12px] font-semibold px-3 py-1.5 rounded-lg border border-[#e4e4e0] text-[#111110] hover:border-[#111110] whitespace-nowrap'

export default function DealDocuments({ dealId, client, kps, contracts, invoices, money, won, canMakeKp, onMakeKp, onIssueInvoice }: {
  dealId: number
  client: { name?: string | null; phone?: string | null }
  kps: DocKp[]; contracts: DocContract[]; invoices: DocInvoice[]; money: DocMoney; won: boolean
  canMakeKp: boolean
  onMakeKp: () => void
  onIssueInvoice: () => void
}) {
  const steps = documentSteps({ kps, contracts, invoices, money, won })
  const kp = kps[0] ?? null
  const contract = contracts[0] ?? null
  // Следующий шаг — первый невыполненный, который уже можно делать.
  const next = steps.find(s => s.state === 'todo' || s.state === 'progress')?.key

  function actions(key: DocStep['key']) {
    switch (key) {
      case 'kp':
        return kp ? (
          <>
            <Link href={`/kp/${kp.id}/print`} className={A}>Открыть</Link>
            {/* Итоговое КП — правкой этого (не заново). */}
            <Link href={`/kp?edit=${kp.id}`} className={A}>Изменить</Link>
          </>
        ) : canMakeKp ? (
          <button onClick={onMakeKp} className={PRI}>Сделать КП</button>
        ) : (
          <Link href={`/calculator/build?deal=${dealId}`} className={SEC}>Сначала расчёт</Link>
        )
      case 'contract':
        return contract ? (
          <>
            <Link href={`/contracts/${contract.id}/print`} className={A}>Печать</Link>
            <Link href={`/contracts?edit=${contract.id}`} className={A}>Изменить</Link>
          </>
        ) : kp ? (
          <Link href={newContractHref(dealId, kp.id, client)} className={next === 'contract' ? PRI : SEC}>Сделать договор</Link>
        ) : null
      case 'invoice':
        return contract ? (
          <>
            {/* Печатная форма счёта — вкладка печати договора (сумма — предоплата договора). */}
            <Link href={`/contracts/${contract.id}/print?doc=invoice`} className={A}>Печать</Link>
            <button onClick={onIssueInvoice} className={next === 'invoice' ? PRI : SEC}>Выставить и отметить оплату</button>
          </>
        ) : null
      case 'act':
        return contract ? <Link href={`/contracts/${contract.id}/print?doc=act`} className={next === 'act' ? PRI : A}>Печать акта</Link> : null
    }
  }

  return (
    <div className="bg-white border border-[#e4e4e0] rounded-lg overflow-hidden">
      <div className="px-5 py-3 border-b border-[#f0f0ec]">
        <p className="text-[12px] font-semibold text-[#9a9a95] uppercase tracking-wider">Документы сделки</p>
      </div>
      <ol className="divide-y divide-[#f0f0ec]">
        {steps.map((s, i) => (
          <li key={s.key} className={`px-5 py-3 flex items-center gap-3 flex-wrap ${next === s.key ? 'bg-[#fafaf9]' : ''}`}>
            <span className={`w-6 h-6 shrink-0 rounded-full border text-[11px] font-bold flex items-center justify-center ${DOT[s.state]}`}>
              {s.state === 'done' ? '✓' : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] text-[#111110]">
                <span className="font-semibold">{s.title}</span>
                <span className={`ml-2 ${s.state === 'none' ? 'text-[#c4c4be]' : 'text-[#6b6b66]'}`}>{s.status}</span>
              </p>
              {s.hint && <p className={`text-[11px] ${next === s.key ? 'text-[#a15c07]' : 'text-[#9a9a95]'}`}>{s.hint}</p>}
            </div>
            <span className="flex items-center gap-3">{actions(s.key)}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

// Короткая версия для карточки клиента во «Входящих»: четыре шага одной строкой
// и переход в сделку на вкладку «Документы». Только чтение.
export function DealDocsMini({ dealId }: { dealId: number }) {
  const [data, setData] = useState<{ id: number; steps: DocStep[] } | null>(null)
  const [err, setErr] = useState(false)
  useEffect(() => {
    let alive = true
    Promise.all([
      fetch(`/api/deals/${dealId}/documents`).then(r => r.ok ? r.json() : Promise.reject(r.status)),
      fetch(`/api/deals/${dealId}/invoices`).then(r => r.ok ? r.json() : { invoices: [] }),
    ]).then(([d, inv]) => {
      if (!alive) return
      setErr(false)
      setData({ id: dealId, steps: documentSteps({ kps: d.kps ?? [], contracts: d.contracts ?? [], invoices: inv.invoices ?? [], money: null, won: false }) })
    }, () => { if (alive) setErr(true) })
    return () => { alive = false }
  }, [dealId])
  if (err) return <span className="text-[var(--mg-label3)]">не загрузились</span>
  if (!data || data.id !== dealId) return <span className="text-[var(--mg-label3)]">…</span>
  return (
    <a href={`/crm/deal/${dealId}#docs`} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 hover:underline">
      {data.steps.map(s => (
        <span key={s.key} title={s.status}
          className={s.state === 'done' ? 'text-[var(--mg-green)]' : s.state === 'progress' ? 'text-[var(--mg-orange)]' : s.state === 'todo' ? '' : 'text-[var(--mg-label3)]'}>
          {s.state === 'done' ? '✓ ' : ''}{s.title}
        </span>
      ))}
      <span className="text-[var(--mg-label3)]">→</span>
    </a>
  )
}
