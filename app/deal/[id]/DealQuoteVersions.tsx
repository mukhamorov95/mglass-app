'use client'

import { useEffect, useRef, useState } from 'react'
import type { CalculationFamily } from '@/lib/kp/calculationRevisions'
import { BTN, BTN_PRI } from '@/lib/crm/ui'

type Version = { id: number; status: string }
type Props<T extends Version> = {
  families: CalculationFamily<T>[]
  describe: (version: T) => string
  onCancel: () => void
  onConfirm: (versions: T[]) => void
}

export default function DealQuoteVersions<T extends Version>({ families, describe, onCancel, onConfirm }: Props<T>) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [picked, setPicked] = useState<Record<number, number>>({})
  useEffect(() => {
    const el = dialog.current
    if (el && !el.open) el.showModal()
  }, [])

  const choose = (f: CalculationFamily<T>) => f.versions.find(c => c.id === picked[f.key]) ?? f.latest
  return (
    <dialog ref={dialog} onClose={onCancel} aria-labelledby="deal-kp-versions-title"
      className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-[var(--mg-separator)] bg-[var(--mg-surface)] p-5 text-[var(--mg-label)] shadow-xl backdrop:bg-black/40">
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); onConfirm(families.map(choose)) }}>
        <div>
          <h2 id="deal-kp-versions-title" className="text-[17px] font-semibold">Проверьте версии расчётов для КП</h2>
          <p className="mt-1 text-[13px] text-[var(--mg-label2)]">Для каждого пересчёта возьмём только одну версию. По умолчанию выбрана последняя; проверьте, что это нужная комплектация.</p>
        </div>
        {families.filter(f => f.versions.length > 1).map(f => (
          <label key={f.key} className="block text-[13px] font-medium">
            Цепочка расчёта №{f.key}
            <select value={choose(f).id} onChange={e => setPicked(p => ({ ...p, [f.key]: Number(e.target.value) }))}
              className="mt-1 min-h-11 w-full rounded-lg border border-[var(--mg-separator)] bg-[var(--mg-surface)] px-2 text-[16px] sm:text-[13px]">
              {f.versions.map(v => (
                <option key={v.id} value={v.id}>{describe(v)}{v.id === f.latest.id ? ' · последняя' : ''}{v.status === 'approved' ? ' · согласована' : ''}</option>
              ))}
            </select>
          </label>
        ))}
        <p className="text-[12px] text-[var(--mg-label2)]">
          Самостоятельные расчёты останутся отдельными позициями. Клиенту ничего не отправится.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={BTN} onClick={() => dialog.current?.close()}>Отмена</button>
          <button type="submit" className={BTN_PRI}>Открыть черновик КП</button>
        </div>
      </form>
    </dialog>
  )
}
