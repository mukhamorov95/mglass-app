'use client'

import { useEffect, useRef } from 'react'
import JsBarcode from 'jsbarcode'

// Одна наклейка на физический лист. Общая для печати по заказу и для перепечатки после
// закалки — иначе две страницы разойдутся, и в цеху поедут наклейки двух видов.
//
// Главное в вёрстке — РАЗМЕР. Разбор 05.12.2026: соседние позиции одного заказа
// различались на 10 и 17 мм при одном стекле, и на наклейке это была обычная строка
// среди прочих. Теперь размер — самое крупное на наклейке после номера позиции, а
// похожие позиции названы прямо на ней.

export function Barcode({ value, height = 34 }: { value: string; height?: number }) {
  const ref = useRef<SVGSVGElement>(null)
  useEffect(() => {
    if (ref.current) {
      try { JsBarcode(ref.current, value, { format: 'CODE128', width: 1.4, height, displayValue: true, fontSize: 11, margin: 0, textMargin: 1 }) } catch { /* ignore */ }
    }
  }, [value, height])
  return <svg ref={ref} className="w-full" />
}

export type DetailLabelProps = {
  orderLabel: string
  clientName: string
  deadline: string | null
  /** Номер позиции для человека, с единицы. */
  pos: number
  /** Номер листа и сколько всего — null, когда лист в позиции один. */
  piece: number | null
  qty: number
  dims: string
  glass: string
  flags: string
  route: string
  /** «Похожа на Поз.2, Поз.3 — сверь ширину» */
  similar: string | null
  tempering: boolean
  code: string
  /** Наклейка напечатана заново после закалки — старую выбросили. */
  reprinted?: boolean
}

export default function DetailLabel(p: DetailLabelProps) {
  return (
    <div className="label bg-white border border-[#e4e4e0] rounded-lg p-3 w-[240px]">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[16px] font-extrabold text-[#111110] leading-none">{p.orderLabel}</p>
        <p className="text-[13px] font-extrabold text-white bg-[#111110] rounded px-2 py-[3px] leading-none whitespace-nowrap">
          Поз.{p.pos}{p.piece != null && p.piece > p.qty ? ` · № ${p.piece} замена` : p.qty > 1 && p.piece != null ? ` · ${p.piece}/${p.qty}` : ''}
        </p>
      </div>

      <p className="text-[10px] text-[#6b6b66] truncate mt-0.5">{p.clientName}{p.deadline ? ` · ${p.deadline}` : ''}</p>

      {/* Размер — главное на наклейке: по нему лист отличают от соседнего */}
      <p className="text-[24px] font-extrabold text-[#111110] leading-none mt-1.5 tracking-tight">
        {p.dims}<span className="text-[12px] font-normal text-[#6b6b66] tracking-normal"> мм</span>
      </p>

      <p className="text-[11px] text-[#111110] mt-1">{p.glass || '—'}</p>
      {p.flags && <p className="text-[10px] text-[#6b6b66] mt-0.5">{p.flags}</p>}

      {p.similar && (
        <p className="text-[10px] font-bold text-[#111110] bg-[#f0f0ec] border border-[#111110] rounded px-1.5 py-1 mt-1.5 leading-tight">
          ⚠ {p.similar}
        </p>
      )}

      <p className="text-[9px] text-[#9a9a95] mt-1 leading-tight">Маршрут: {p.route}</p>

      {p.reprinted
        ? <p className="text-[10px] font-bold text-[#111110] mt-1 leading-tight">Напечатана после закалки</p>
        : p.tempering && <p className="text-[10px] font-bold text-[#111110] mt-1 leading-tight">⚠ Снять перед закалкой и выбросить</p>}

      <div className="mt-1.5"><Barcode value={p.code} /></div>
    </div>
  )
}
