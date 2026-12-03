import { readFileSync, writeFileSync } from 'fs'
import { createClient } from '@supabase/supabase-js'
import { prepPricedMaterials } from '@/lib/b2bMaterialPricing'
import { computeQuoteItem } from '@/lib/b2b/computeQuote'
import { loadB2BRates } from '@/lib/b2b/rates'
import { calcTotals, type FacetPrice } from '@/lib/b2bCalculator'
import { retailLine, recommendedMarkup } from '@/lib/partner/counter'
import type { SurchargeRule } from '@/lib/surcharges'
import type { B2BMaterial } from '@/lib/types'

const env = Object.fromEntries(readFileSync('.env.local', 'utf8').split('\n').filter(l => /^[A-Z_]+=/.test(l)).map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, '')] }))
const svc = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)

async function main() {
  const [{ data: mats }, { data: matrix }, { data: facets }, { data: surcharges }, loaded] = await Promise.all([
    svc.from('b2b_materials').select('*').eq('active', true),
    svc.from('glass_price_matrix').select('name,category,price_type,t4,t5,t6,t8,t10,waste_pct'),
    svc.from('facet_prices').select('*').eq('active', true),
    svc.from('b2b_surcharge_rules').select('*').eq('active', true).order('sort_order'),
    loadB2BRates(svc),
  ])
  const priced = prepPricedMaterials((mats ?? []) as B2BMaterial[], (matrix ?? []) as Array<Record<string, unknown>>)
  const byId = new Map(priced.map(m => [m.id, m]))
  const ex = [
    { label: 'Зеркало 600×800, серебро 4 мм', id: 60, w: 600, h: 800, t: false, f: false, holes: false },
    { label: 'Зеркало 500×1600, фацет 10 мм', id: 60, w: 500, h: 1600, t: false, f: true, holes: false },
    { label: 'Фартук 600×2000, осветл. 6 мм, закалка', id: 52, w: 600, h: 2000, t: true, f: false, holes: false },
    { label: 'Душ 900×2000, 8 мм, закалка, отверстия', id: 4, w: 900, h: 2000, t: true, f: false, holes: true },
  ]
  const d = 10
  const rows: Record<string, number | string>[] = []
  for (const e of ex) {
    const it = computeQuoteItem({ material: byId.get(e.id)!, width: e.w, height: e.h, quantity: 1, hasTempering: e.t, hasFacet: e.f, facetTypeMm: e.f ? 10 : null, hasHoles: e.holes, shape: 'rect', applyMinPrice: true },
      { facetPrices: (facets ?? []) as FacetPrice[], surchargeRules: (surcharges ?? []) as SurchargeRule[], rates: loaded.rates })
    const t = calcTotals([{ ...it, localId: 'x' }], d)
    const t0 = calcTotals([{ ...it, localId: 'x' }], 0)
    const retail = retailLine(t.totalAfterDiscount, recommendedMarkup(d))
    rows.push({ label: e.label, retail, partnerPays: t.totalAfterDiscount, costIncVat: t.totalCostWithVat, vat: t.vatToState, keep: t.profit, saleExVat: t.totalSaleExVatAfterDiscount, partnerKeeps: retail - t.totalAfterDiscount, list: t0.totalAfterDiscount, keepAtList: t0.profit })
    console.log(JSON.stringify({
      label: e.label, list: t0.totalAfterDiscount, partnerPays: t.totalAfterDiscount,
      costExVat: t.totalCostExVat, costIncVat: t.totalCostWithVat, saleExVat: t.totalSaleExVatAfterDiscount, vatToState: t.vatToState,
      weKeep: t.profit, marginPct: Math.round(t.profit / t.totalSaleExVatAfterDiscount * 1000) / 10,
      weKeepAtList: t0.profit, marginAtListPct: Math.round(t0.profit / t0.totalSaleExVatAfterDiscount * 1000) / 10,
      retail, partnerKeeps: retail - t.totalAfterDiscount,
      costParts: { material: Math.round(it.costMaterial ?? 0), services: Math.round((it.costExVat ?? 0) - (it.costMaterial ?? 0)) },
    }))
  }
  const f = (n: number) => Math.round(n).toLocaleString('ru-RU') + ' ₽'
  const pct = (n: number) => (Math.round(n * 10) / 10).toLocaleString('ru-RU') + ' %'
  const VAT = 1.22
  const sumKeep = rows.reduce((s, r) => s + (r.keep as number), 0)
  const sumSale = rows.reduce((s, r) => s + (r.saleExVat as number), 0)
  const mixMargin = sumKeep / sumSale
  const factMargin = 0.29   // честная маржа внешних заказчиков июль–август после скидки 10 % (второй мозг, 01.10)
  const avgKeep = sumKeep / rows.length
  const scen = [30000, 75000, 150000].map(R => ({ R, fact: R / VAT * factMargin, mix: R / VAT * mixMargin }))
  const samples = [{ n: 'Душевая M1 + 3–4 зеркала', c: 14700 + 1500 }, { n: 'Душевая M2 + 3–4 зеркала', c: 20600 + 1500 }]
  const trips = [2000, 3000, 5000].map(c => ({ c, n: Math.ceil(c / avgKeep) }))
  const tr = rows.map(r => `<tr><td>${r.label}</td><td class=n>${f(r.retail as number)}</td><td class=n>${f(r.partnerPays as number)}</td><td class=n>${f(r.costIncVat as number)}</td><td class=n>${f(r.vat as number)}</td><td class=n><b>${f(r.keep as number)}</b></td><td class=n>${pct((r.keep as number) / (r.saleExVat as number) * 100)}</td></tr>`).join('')
  const check = rows.every(r => (r.costIncVat as number) + (r.vat as number) + (r.keep as number) === r.partnerPays)
  const html = `<!doctype html><html lang=ru><head><meta charset=utf-8><title>Экономика точки — внутреннее</title><style>
@page{size:A4;margin:0}*{box-sizing:border-box}body{margin:0;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#111110;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.s{width:210mm;height:296mm;overflow:hidden;padding:13mm 14mm;display:flex;flex-direction:column;gap:5mm}
.tag{display:inline-block;background:#c0453a;color:#fff;font-size:10.5px;font-weight:700;letter-spacing:.06em;padding:1.2mm 2.5mm;border-radius:1.5mm}
h1{font-size:22px;margin:2mm 0 0;letter-spacing:-.01em}h2{font-size:11.5px;text-transform:uppercase;letter-spacing:.07em;color:#c0453a;margin:0 0 2mm}
p,li{font-size:12px;line-height:1.5;margin:0}ul{margin:0;padding-left:4.5mm}
table{width:100%;border-collapse:collapse;font-size:11.5px}th{text-align:left;font-size:9.5px;color:#6b6b66;text-transform:uppercase;letter-spacing:.03em;border-bottom:1.5px solid #111110;padding:0 1.5mm 1.5mm 0;vertical-align:bottom}
td{border-bottom:1px solid #e4e4e0;padding:2mm 1.5mm 2mm 0}.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.note{font-size:10.5px;color:#6b6b66;line-height:1.45}.box{background:#f5f5f3;border-radius:2.5mm;padding:3mm 4mm}
</style></head><body><div class=s>
<div><span class=tag>ВНУТРЕННЕЕ · ПАРТНЁРУ НЕ ПОКАЗЫВАТЬ</span><h1>Сколько мы зарабатываем на точке</h1><p class=note>Посчитано движком цены на справочниках прода 01.10.2026: общий прайс, скидка партнёра 10 %, НДС 22 %.</p></div>
<div><h2>С одной позиции</h2><table><thead><tr><th>Изделие</th><th class=n>Покупатель<br>платит точке</th><th class=n>Точка платит<br>нам</th><th class=n>Материал и<br>обработка, с НДС</th><th class=n>НДС<br>в бюджет</th><th class=n>Остаётся<br>нам</th><th class=n>Доля выручки<br>без НДС</th></tr></thead><tbody>${tr}</tbody></table>
<p class=note style="margin-top:2mm">Строка сходится: «точка платит нам» = материал и обработка + НДС в бюджет + остаётся нам${check ? ' (проверено по всем строкам)' : ' — ⚠ НЕ СХОДИТСЯ'}. «Остаётся нам» — до окладов цеха, аренды, рейса на точку и прибыли. Зеркало 600×800 стоит по минимальной цене позиции (прайс 1 500 ₽), поэтому доля такая высокая.</p></div>
<div class=box><h2>Ответ на вопрос «1 350 — это уже со скидкой?»</h2><ul>
<li>Да. Прайс зеркала 600×800 — ${f(rows[0].list as number)}, точке −10 % = <b>${f(rows[0].partnerPays as number)}</b>. Без скидки нам осталось бы ${f(rows[0].keepAtList as number)}, со скидкой — ${f(rows[0].keep as number)}.</li>
<li>Цену покупателю точка назначает сама: наценка в её профиле. Мы ставим умолчание — покупатель платит наш прайс + 25 % (при скидке 10 % это наценка 39 % на закупку точки). Точка может поставить больше или меньше; наши ${f(rows[0].partnerPays as number)} от этого не меняются.</li></ul></div>
<div><h2>С точки в месяц</h2><table><thead><tr><th>Точка закупает у нас (с НДС)</th><th class=n>Остаётся нам при честной марже 29 %<br>(факт внешних заказчиков, июль–август)</th><th class=n>Остаётся нам при марже как в листке<br>${pct(mixMargin * 100)}</th></tr></thead><tbody>
${scen.map(x => `<tr><td>${f(x.R)} в месяц${x.R === 30000 ? ' — порог «стоп»' : x.R === 75000 ? ' — один средний B2B-клиент' : ' — порог «добавляем точки»'}</td><td class=n>${f(x.fact)}</td><td class=n>${f(x.mix)}</td></tr>`).join('')}
</tbody></table></div>
<div class=cols style="display:grid;grid-template-columns:1fr 1fr;gap:6mm">
<div><h2>Разовые вложения в точку</h2><table><tbody>${samples.map(x => `<tr><td>${x.n}</td><td class=n>≈ ${f(x.c)}</td></tr>`).join('')}</tbody></table><p class=note style="margin-top:1.5mm">Себестоимость образцов: расчёты №132 и №134 от 04.09, зеркала по справочнику. Образцы остаются нашими. При 75 тыс ₽ закупки в месяц окупаются за ${Math.ceil(samples[0].c / scen[1].fact)}–${Math.ceil(samples[1].c / scen[1].fact)} мес. (при марже 29 %).</p></div>
<div><h2>Рейс на точку — главный расход</h2><table><tbody>${trips.map(x => `<tr><td>Если рейс стоит ${f(x.c)}</td><td class=n>окупают ${x.n} ${x.n % 10 >= 2 && x.n % 10 <= 4 && (x.n % 100 < 12 || x.n % 100 > 14) ? 'заказа' : 'заказов'}</td></tr>`).join('')}</tbody></table><p class=note style="margin-top:1.5mm">В среднем на позицию листка остаётся ${f(avgKeep)}. Стоимость рейса — ❓ назови, пересчитаю. Поэтому привоз на точку — в фиксированные дни, заказы копятся к рейсу.</p></div></div>
<div class=box><h2>Вывод финдиректора</h2><ul>
<li>Скидка точки (10 %) та же, что у 94 % внешних заказчиков, поэтому на заказе мы зарабатываем не меньше, чем в обычном B2B. Мелочь даже выгоднее: её держит минимальная цена позиции.</li>
<li>Рискуем не ценой, а расходами вокруг заказа: рейсы, время на партнёров, выдача. Стратегия выгодна, если точка даёт от 75 тыс ₽ в месяц и рейсы идут по дням. При 30 тыс ₽ нам остаётся ≈7 тыс ₽ в месяц — это 2–3 рейса, и на точке ничего не заработано.</li>
<li>Ступени скидки выше 10 % — только с 150 тыс ₽/мес: при 15 % маржа уходит ниже порога 25 %.</li></ul></div>
</div></body></html>`
  writeFileSync('outputs/M-Glass-экономика-точки-ВНУТРЕННЕЕ-2026-10-01.html', html)
  console.log('mixMargin', mixMargin, 'avgKeep', avgKeep, 'check', check, JSON.stringify(scen))
}
main()
