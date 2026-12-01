'use client'

// Лист отгрузки Шовер Гласс: что уехало, по заказам, с весом и графами подписи.
// Схема та же, что у ведомости «Срочно отгрузить» (владелец 01.12.2026): заказы
// собраны группами — шапка заказа, под ней его изделия, — и у каждой строки клетка
// для отметки. Плоский список, где номер заказа повторялся в каждой строке, на руках
// в цеху не читался: глазами приходилось собирать заказ обратно.

import { use, useEffect, useRef, useState } from 'react'
import SheetActions from '@/components/SheetActions'
import { loadJson } from '@/lib/toast'
import { orderInShipment, orderInShipmentText, shipmentTotals } from '@/lib/production/clientShipments'
import { fmtDay, fmtKg, fmtRub, type ShipmentLine, type ShipmentsData } from '../../types'

export default function ShipmentPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const [data, setData] = useState<ShipmentsData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const sheet = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void loadJson<ShipmentsData>('/api/production/client-shipments').then(r => {
      if (r.error !== null) setError(r.error)
      else setData(r.data)
    })
  }, [])

  if (error) return <p className="p-6 text-[13px] text-red-700">Не удалось загрузить: {error}. Обновите страницу.</p>
  if (!data) return <p className="p-6 text-[13px] text-[#9a9a95]">Загружаю…</p>
  const s = data.shipments.find(x => x.id === Number(id))
  if (!s) return <p className="p-6 text-[13px] text-[#6b6b66]">Такой отгрузки нет.</p>

  const t = shipmentTotals(s.lines)
  const money = data.canMoney
  const cols = money ? 6 : 5

  // Порядок заказов — как в отгрузке: по первой строке. Внутри заказа строки не трогаем.
  const groups: { order_id: number; lines: ShipmentLine[] }[] = []
  for (const l of s.lines) {
    const g = groups.find(x => x.order_id === l.order_id)
    if (g) g.lines.push(l)
    else groups.push({ order_id: l.order_id, lines: [l] })
  }

  // «Здесь 3 из 11, раньше уехало 2, останется 6» — то же, что было отдельным блоком
  // внизу листа; теперь стоит в шапке своего заказа.
  const orderNote = (orderId: number, here: ShipmentLine[]) => {
    const order = data.orders.find(o => o.id === orderId)
    if (!order) return null
    const v = orderInShipment(order.lines, key => here.filter(l => l.key === key).reduce((n, l) => n + l.qty, 0), s.status === 'shipped')
    // Весь заказ уехал одной машиной — это самый частый случай, и две строки
    // «в этой отгрузке весь заказ, после отправки заказ отгружен полностью»
    // переносом съедали шапку. Длинный текст нужен только когда заказ делится.
    if (v.wholeHere && v.remaining === 0 && v.earlier === 0) return 'весь заказ'
    const text = orderInShipmentText(v, s.status === 'shipped', !!order.rest_off)
    const parts = [text.here, text.earlier, text.after].filter(Boolean)
      .map(x => String(x).charAt(0).toLowerCase() + String(x).slice(1))
    return parts.length ? parts.join(', ') : null
  }

  return (
    <div className="min-h-screen bg-white p-4 sm:p-6 text-[#111110] print:p-0">
      <div className="max-w-[210mm] mx-auto space-y-4 print:max-w-none">
        <SheetActions sheet={sheet} fileName={`Лист отгрузки ${data.title} ${fmtDay(s.ship_date)}, №${s.id}.pdf`} backHref="/production-app/shower-glass?tab=shipments" backLabel="К отгрузкам" />
        {/* Ширина листа не зависит от экрана: с телефона файл выходит таким же, как с компьютера. */}
        <div className="overflow-x-auto print:overflow-visible">
        <div ref={sheet} className="w-[190mm] mx-auto bg-white space-y-4 print:w-auto">
        <div>
          <h1 className="text-[18px] font-semibold">Лист отгрузки от {fmtDay(s.ship_date)} — {data.title}</h1>
          <p className="text-[13px] text-[#4b4b47]">
            Заказов {t.orders} · изделий {t.pieces} шт. · {fmtKg(t.weight)}
            {s.status === 'draft' ? ' · черновик, ещё не отправлена' : ''}
          </p>
        </div>
        <table className="w-full text-[12px] border-collapse">
          <thead>
            <tr className="border-b-2 border-[#111110] text-left">
              <th className="py-1.5 pr-2">Изделие</th>
              <th className="py-1.5 pr-2 whitespace-nowrap">Размер, мм</th>
              <th className="py-1.5 pr-2 text-right whitespace-nowrap">Шт.</th>
              <th className="py-1.5 pr-2 text-right whitespace-nowrap">Вес</th>
              {money && <th className="py-1.5 pr-2 text-right whitespace-nowrap">Сумма</th>}
              <th className="py-1.5 pl-6 text-right whitespace-nowrap w-[26mm]">Погружено</th>
            </tr>
          </thead>
          {groups.map(({ order_id, lines }, i) => {
            const head = lines[0]
            const note = orderNote(order_id, lines)
            return (
              <tbody key={order_id}>
                <tr className="bg-[#f0f0ec] border-t-2 border-[#111110]">
                  <td colSpan={cols} className="py-1.5 px-1.5">
                    <span className="text-[14px] font-bold">{i + 1}. Заказ {head.order_no}</span>
                    {head.client_no && <span className="font-semibold"> · № Шовер Гласс {head.client_no}</span>}
                    <span className="text-[#4b4b47]"> · изделий {lines.reduce((n, l) => n + l.qty, 0)} шт. · {fmtKg(lines.reduce((n, l) => n + l.weight, 0))}</span>
                    {note && <span className="text-[#4b4b47]"> · {note}</span>}
                  </td>
                </tr>
                {lines.map(l => (
                  <tr key={`${l.order_id}-${l.key}`} className="border-b border-[#e4e4e0] align-top">
                    <td className="py-1.5 pr-2 pl-1.5">
                      {l.label}
                      {l.own_cost && <span className="text-[#6b6b66]"> (переделка за счёт M GLASS)</span>}
                    </td>
                    <td className="py-1.5 pr-2 whitespace-nowrap">{l.size || '—'}</td>
                    <td className="py-1.5 pr-2 text-right whitespace-nowrap">{l.qty < l.lineQty ? `${l.qty} из ${l.lineQty}` : l.qty}</td>
                    <td className="py-1.5 pr-2 text-right whitespace-nowrap">{fmtKg(l.weight)}</td>
                    {money && <td className="py-1.5 pr-2 text-right whitespace-nowrap">{l.own_cost ? <span className="text-[#9a9a95]">({fmtRub(l.amount)})</span> : fmtRub(l.amount)}</td>}
                    {/* Клетка прижата вправо: слева остаётся поле, в котором цех пишет ручкой пометки («УП») */}
                    <td className="py-1.5 pl-6 text-right"><span className="inline-block w-4 h-4 border border-[#111110]" /></td>
                  </tr>
                ))}
              </tbody>
            )
          })}
          <tfoot>
            <tr className="font-semibold border-t-2 border-[#111110]">
              <td className="py-2 pr-2 pl-1.5" colSpan={2}>Итого: заказов {t.orders}</td>
              <td className="py-2 pr-2 text-right whitespace-nowrap">{t.pieces}</td>
              <td className="py-2 pr-2 text-right whitespace-nowrap">{fmtKg(t.weight)}</td>
              {money && <td className="py-2 pr-2 text-right whitespace-nowrap">{fmtRub(t.amount)}</td>}
              <td />
            </tr>
          </tfoot>
        </table>
        <div className="pdf-keep grid grid-cols-2 gap-8 pt-10 text-[12px]">
          <p className="border-t border-[#111110] pt-1">Отгрузил</p>
          <p className="border-t border-[#111110] pt-1">Принял</p>
        </div>
        </div>
        </div>
      </div>
    </div>
  )
}
