'use client'

import { useEffect, useState, use } from 'react'
import Link from 'next/link'
import DetailLabel from '@/components/production/DetailLabel'
import { formatLabelCode } from '@/lib/production/labelCode'
import { fmtDay } from '../../types'

// Перепечатка наклеек после закалки.
//
// Наклейку снимают перед печью и выбрасывают — материалов, которые переживут 700 °C с
// обдувом, под наш процесс нет (проверено 05.12.2026). Клеить ту же обратно нечем:
// после печи листы различает только маркер на стекле. Поэтому после приёмки наклейки
// печатаются ЗАНОВО по составу вернувшегося листа.
//
// Код на перепечатанной наклейке — БЕЗ номера листа (MG-заказ-позиция). Это не упущение:
// какой именно лист позиции вернулся, система не знает, а скан такой наклейки берёт первый
// свободный лист (lib/production/labelCode, парсер и маршрут piece-mark это умеют с Л3).
// Счёт «20 из 39» при этом остаётся верным.

type Row = {
  order_id: number; order_no: string; item_index: number
  material: string; thickness: number | null
  width: number | null; height: number | null
  qty: number; returned_qty: number; broken_qty: number
}
type Batch = { id: number; batch_date: string; status: string; rows: Row[] }

const PRINT_CSS = `
@media print {
  @page { size: 58mm auto; margin: 2mm; }
  body { background: #fff; }
  .no-print { display: none !important; }
  .label { page-break-after: always; box-shadow: none !important; border: none !important; width: 54mm !important; }
}
`

export default function TemperingLabelsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const [batch, setBatch] = useState<Batch | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch(`/api/production/tempering/${Number(id)}/returned`)
      .then(async r => {
        if (!r.ok) { setError(await r.text().then(t => t.slice(0, 200)).catch(() => 'Лист не найден')); return }
        setBatch(await r.json() as Batch)
      })
      .catch(() => setError('Сеть недоступна'))
      .finally(() => setLoading(false))
  }, [id])

  if (loading) return <div className="min-h-screen flex items-center justify-center text-[13px] text-[#9a9a95]">Загрузка…</div>
  if (error || !batch) return <div className="min-h-screen flex items-center justify-center text-[13px] text-red-600">{error ?? 'Лист не найден'}</div>

  // Одна наклейка на каждый вернувшийся лист.
  const labels = batch.rows.flatMap(r =>
    Array.from({ length: Math.max(0, r.returned_qty) }, (_, k) => ({ row: r, n: k + 1 })))

  const pieces = labels.length

  return (
    <div className="min-h-screen bg-[#f5f5f3]">
      <style>{PRINT_CSS}</style>

      <div className="no-print sticky top-0 bg-white border-b border-[#e4e4e0] px-4 py-3 flex items-center justify-between">
        <div>
          <p className="text-[15px] font-bold text-[#111110]">Наклейки после закалки · лист от {fmtDay(batch.batch_date)}</p>
          <p className="text-[12px] text-[#9a9a95]">{pieces} шт. вернулось — по наклейке на лист</p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/production-app/tempering" className="text-[13px] text-[#6b6b66] px-3 py-2">← Закалка</Link>
          <button onClick={() => window.print()} disabled={pieces === 0}
            className="px-4 py-2 bg-[#111110] text-white text-[13px] font-semibold rounded-lg disabled:opacity-40">🖨 Печать</button>
        </div>
      </div>

      {pieces === 0 ? (
        <p className="p-4 text-[13px] text-[#6b6b66]">
          По этому листу ещё ничего не принято. Наклейки печатаются по вернувшемуся: сначала приёмка.
        </p>
      ) : (
        <div className="p-4 flex flex-wrap gap-3">
          {labels.map(({ row, n }, i) => (
            <DetailLabel
              key={`${row.order_id}-${row.item_index}-${i}`}
              orderLabel={row.order_no}
              clientName=""
              deadline={null}
              pos={row.item_index + 1}
              piece={row.returned_qty > 1 ? n : null}
              qty={row.returned_qty}
              dims={row.width && row.height ? `${row.width}×${row.height}` : '—'}
              glass={`${row.material}${row.thickness ? ` ${row.thickness} мм` : ''}`}
              flags="после закалки"
              route="Упаковка"
              similar={null}
              tempering={false}
              reprinted
              code={formatLabelCode(row.order_id, row.item_index)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
