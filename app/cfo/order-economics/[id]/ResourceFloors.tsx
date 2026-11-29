import Link from 'next/link'
import { CENTER_LABEL, MACHINE_LABEL } from '@/lib/economics/engine/technology'
import type { OrderQuote } from '@/lib/economics/orderQuote'
import type { MdRateWithBasis } from '@/lib/lab/mdRate'
import type { Range } from '@/lib/economics/classification/vat'

// Блок «Границы по потреблению ресурсов» (этап Ц2). Одного числа здесь не бывает: пока нормы
// не замерены, цена — вилка, и «не учтено» стоит сверху, а не в сноске.

const rub = (x: number) => Math.round(x).toLocaleString('ru-RU').replace(/ /g, ' ')
const band = (r: Range, unit = ' ₽') =>
  Math.round(r.lo) === Math.round(r.hi) ? `${rub(r.lo)}${unit}` : `${rub(r.lo)} … ${rub(r.hi)}${unit}`
// minutesByCenter даёт минуты, а bottleneck.hours — уже часы: две разные единицы, две функции.
const hours = (r: Range) => bandH({ lo: r.lo / 60, hi: r.hi / 60 })
const bandH = (r: Range) => {
  const f = (x: number) => x.toFixed(x < 10 ? 2 : 1)
  return f(r.lo) === f(r.hi) ? `${f(r.lo)} ч` : `${f(r.lo)} … ${f(r.hi)} ч`
}

const COVER_LABEL: Record<string, string> = {
  none: 'не покрывает даже переменные затраты',
  variable: 'покрывает переменные затраты, но не производственную себестоимость',
  production: 'покрывает производственную себестоимость, но не все расходы предприятия',
  sustainable: 'покрывает все расходы предприятия',
}
const COVER_CLASS: Record<string, string> = {
  none: 'text-red-600', variable: 'text-red-600', production: 'text-amber-600', sustainable: 'text-emerald-600',
}

type Props = {
  quote: OrderQuote
  coverage: 'none' | 'variable' | 'production' | 'sustainable'
  rate: MdRateWithBasis
  profit: number
  profile: 'detailed' | 'with_coarse'
  orderId: string
  // Пол по действующему справочнику b2b_rates: сверяем, а не вводим новый.
  currentFloor: { total: number; lines: { label: string; perPiece: number; qty: number }[] } | null
  // «Остаётся с заказа» из lib/unitEconomics — другая величина с похожим названием.
  contribution: number
}

export default function ResourceFloors(p: Props) {
  const { quote: q } = p
  const other = p.profile === 'detailed' ? 'with_coarse' : 'detailed'
  const href = (profile: string) => `/cfo/order-economics/${p.orderId}?profile=${profile}&profit=${p.profit}`

  if (!q.cost) {
    return (
      <div className="bg-white rounded-lg border border-[#e4e4e0] p-4">
        <p className="text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest mb-2">Границы по потреблению ресурсов</p>
        <p className="text-xs text-amber-700">{q.moneyWhy}</p>
      </div>
    )
  }

  const f = q.cost.floors
  const centers = Object.entries(q.minutes) as [string, { labour: Range; machine: Range; setupLabour: Range }][]

  return (
    <div className="bg-white rounded-lg border border-[#e4e4e0] overflow-hidden">
      <div className="px-4 py-2.5 border-b border-[#e4e4e0] flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest">Границы по потреблению ресурсов</p>
        <p className="text-[10px] text-[#9a9a95] font-mono">
          {q.stamp.tech}{q.stamp.finance ? ` · ${q.stamp.finance}` : ''} · режим норм: {p.profile === 'detailed' ? 'подробные' : '+ грубые'}{' '}
          <Link href={href(other)} className="text-blue-600 underline">переключить</Link>
        </p>
      </div>

      {/* Сначала честность, потом цифры: вилка и пропуски — наверху. */}
      {q.missing.length > 0 && (
        <div className="px-4 py-3 border-b border-[#f0f0ec] bg-[#fffdf5]">
          <p className="text-[10px] font-semibold text-amber-700 uppercase tracking-widest mb-1.5">Не учтено — {q.missing.length}</p>
          <ul className="text-[11px] text-[#6b6b66] space-y-0.5 leading-relaxed">
            {q.missing.map((m, i) => <li key={i}>· {m.what}{m.partKey ? ` (${m.partKey})` : ''}</li>)}
          </ul>
          <p className="text-[10px] text-[#9a9a95] mt-1.5 leading-relaxed">
            Пустая норма — не ноль. Каждая строка здесь опускает границу цены: граница ниже настоящей, а не точнее.
          </p>
        </div>
      )}

      <div className="px-4 py-3 border-b border-[#f0f0ec] grid sm:grid-cols-3 gap-3">
        <Floor label="Переменные" value={band(f.variable)} note="материал, закалка, комплектующие, расходники" />
        <Floor label="Производственная" value={band(f.production)} note="плюс время людей и станков и общепроизводственные" />
        <Floor label="Все расходы предприятия" value={band(f.sustainable)} note="плюс административные и коммерческие" bold />
      </div>

      <div className="px-4 py-3 border-b border-[#f0f0ec] text-xs space-y-1">
        <div className="flex flex-wrap justify-between gap-2">
          <span className="text-[#6b6b66]">Цена заказа без НДС</span>
          <span className="font-mono font-semibold text-[#111110]">{rub(q.revenueExVat)} ₽</span>
        </div>
        <p className={`text-[11px] font-medium ${COVER_CLASS[p.coverage]}`}>Эта цена {COVER_LABEL[p.coverage]}.</p>
        {q.margin && (
          <p className="text-[11px] text-[#9a9a95] leading-relaxed">
            Маржинальный доход заказа {band(q.margin.md)}
            {q.margin.mdPerLabourH && <> · {band(q.margin.mdPerLabourH)} за час времени людей</>}.
            Это не «остаётся с заказа» ({rub(p.contribution)} ₽) из прежней модели: там другая себестоимость — старые ставки и упаковка по 120 ₽/м².
            Два числа стоят рядом намеренно; какое из них главное на экране заказа, решает владелец.
          </p>
        )}
      </div>

      {/* Рекомендованная цена: ставка не назначена, а посчитана. */}
      <div className="px-4 py-3 border-b border-[#f0f0ec] text-xs">
        <p className="text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest mb-1.5">Цена под нужный заработок</p>
        {p.rate.why || !q.recommended ? (
          <p className="text-[11px] text-amber-700 leading-relaxed">{p.rate.why ?? 'ставка за час не посчитана'}</p>
        ) : (
          <>
            <div className="flex flex-wrap justify-between gap-2">
              <span className="text-[#6b6b66]">При целевой прибыли {rub(p.profit)} ₽ в месяц</span>
              <span className="font-mono font-semibold text-[#111110]">{band(q.recommended.price)}</span>
            </div>
            <p className="text-[11px] text-[#9a9a95] mt-1 leading-relaxed">
              Ставка {rub(p.rate.lo)} … {rub(p.rate.hi)} ₽ за час (взята середина {rub(p.rate.mid)}) = расходы месяца{' '}
              {band(p.rate.monthCost)} ÷ проданные часы {p.rate.soldHours.lo.toFixed(0)} … {p.rate.soldHours.hi.toFixed(0)} ч
              по {p.rate.orders} заказам за {p.rate.days} дней{p.rate.skipped > 0 ? `; ещё у ${p.rate.skipped} заказов нормированного времени не посчитано` : ''}.
              Время этого заказа — {bandH(q.recommended.labourHours)} людей.
            </p>
            {p.rate.concentration && p.rate.concentration.share > 0.25 && (
              <p className="text-[11px] text-amber-700 mt-1 leading-relaxed">
                Знаменатель собран неровно: {p.rate.concentration.orders} самых тяжёлых заказа дают{' '}
                {Math.round(p.rate.concentration.share * 100)}% часов окна. Ставка — средняя по окну, а не устойчивая норма;
                уйдут такие заказы — ставка вырастет.
              </p>
            )}
            <p className="text-[10px] text-[#9a9a95] mt-1 leading-relaxed">
              Знаменатель — проданные часы, а не мощность цеха: свободное время никто не оплачивает. И не часы одного участка:
              деление всех расходов на фонд узкого места меняет ставку в разы от того, какой участок им назвать.
            </p>
          </>
        )}
      </div>

      <div className="px-4 py-3 border-b border-[#f0f0ec]">
        <p className="text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest mb-2">
          Время по участкам — люди и станок считаются раздельно
        </p>
        {centers.length === 0 ? (
          <p className="text-xs text-[#9a9a95]">Нормированных операций в заказе нет.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[11px] whitespace-nowrap">
              <thead><tr className="text-[10px] text-[#9a9a95] border-b border-[#f5f5f3]">
                <th className="py-1 pr-3 text-left font-medium">Участок</th>
                <th className="py-1 pr-3 text-right font-medium">Люди</th>
                <th className="py-1 pr-3 text-right font-medium">в т.ч. наладка</th>
                <th className="py-1 text-right font-medium">Станок</th>
              </tr></thead>
              <tbody>
                {centers.map(([id, m]) => (
                  <tr key={id} className="border-b border-[#f7f7f5] last:border-0">
                    <td className="py-1 pr-3 text-[#111110]">{CENTER_LABEL[id as keyof typeof CENTER_LABEL] ?? id}</td>
                    <td className="py-1 pr-3 text-right font-mono">{hours(m.labour)}</td>
                    <td className="py-1 pr-3 text-right font-mono text-[#9a9a95]">{m.setupLabour.hi > 0 ? hours(m.setupLabour) : '—'}</td>
                    <td className="py-1 text-right font-mono text-[#6b6b66]">
                      {m.machine.hi > 0 ? `${hours(m.machine)} · ${MACHINE_LABEL[id as keyof typeof MACHINE_LABEL] ?? ''}` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {q.cost.bottleneck && (
          <p className="text-[11px] text-[#6b6b66] mt-2">
            Самый занятый ресурс заказа — <span className="text-[#111110] font-medium">{q.cost.bottleneck.label}</span>:{' '}
            {bandH(q.cost.bottleneck.hours)}, это {(q.cost.bottleneck.share * 100).toFixed(q.cost.bottleneck.share < 0.1 ? 1 : 0)}%
            {' '}месячного фонда этого участка — не доля времени заказа.
          </p>
        )}
      </div>

      <div className="px-4 py-3 text-xs">
        <p className="text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest mb-1.5">Сверка с действующим минимумом позиции</p>
        {!p.currentFloor ? (
          <p className="text-[11px] text-[#9a9a95]">Минимальные цены позиций к этому заказу не применяются.</p>
        ) : (
          <>
            <div className="flex flex-wrap justify-between gap-2">
              <span className="text-[#6b6b66]">Минимум по справочнику b2b_rates, на все позиции</span>
              <span className="font-mono font-semibold text-[#111110]">{rub(p.currentFloor.total)} ₽</span>
            </div>
            <ul className="text-[11px] text-[#9a9a95] mt-1 space-y-0.5">
              {p.currentFloor.lines.map((l, i) => (
                <li key={i}>· {l.label}: {rub(l.perPiece)} ₽ × {l.qty} шт = {rub(l.perPiece * l.qty)} ₽</li>
              ))}
            </ul>
            <p className="text-[11px] text-[#6b6b66] mt-1.5 leading-relaxed">
              Это защита от мелкого заказа, введённая владельцем, а не расчёт движка. Расхождение с границами выше — находка
              для владельца: справочник по этому экрану не правится.
            </p>
          </>
        )}
      </div>
    </div>
  )
}

function Floor({ label, value, note, bold }: { label: string; value: string; note: string; bold?: boolean }) {
  return (
    <div className={`rounded px-3 py-2.5 ${bold ? 'border-2 border-[#111110]' : 'border border-[#e4e4e0]'}`}>
      <p className="text-[10px] text-[#9a9a95] font-medium">{label}</p>
      <p className="text-sm font-bold font-mono mt-0.5 text-[#111110]">{value}</p>
      <p className="text-[10px] text-[#9a9a95] mt-0.5 leading-snug">{note}</p>
    </div>
  )
}
