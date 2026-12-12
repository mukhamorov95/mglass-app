'use client'

import { useState, useRef, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { calcFinancialModel, savedProfit } from '@/lib/pricing/financialModel'
import { kpFromQuick } from '@/lib/kp/fromQuick'
import { reopenedKpDealId, validKpDealId } from '@/lib/kp/dealLink'
import { discountPercentOf } from '@/lib/calcInvariants'
import { toast, responseError, NETWORK_ERROR } from '@/lib/toast'
import { useAmoLeadFromUrl } from '@/lib/useAmoLead'
import { AmoLeadBanner } from '@/components/AmoLeadBanner'

const numOr = (v: string) => { const n = Number(String(v ?? '').replace(/[^\d.-]/g, '')); return isFinite(n) ? n : 0 }
const RUB = (n: number) => Math.round(n).toLocaleString('ru-RU')

const L = 'block text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest mb-1'
const I = 'w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[14px] outline-none focus:border-[#111110] bg-white'

// Куда лёг сохранённый расчёт помимо «Расчётов». failed — запрос к сделке не прошёл.
type DealLink =
  | { kind: 'attached'; dealId: number }
  | { kind: 'created'; dealId: number }
  | { kind: 'amo'; leadId: number }
  | { kind: 'ambiguous' }
  | { kind: 'none' }
  | { kind: 'failed'; reason: string; dealId: number | null }

// glassCost/hwCost — себестоимость позиции; у корзин, сохранённых до 01.10.2026, их нет.
type CartItem = { title: string; productPrice: number; installTotal: number; sections: number; perSection: number; delivery: number; lift: number; total: number; glassCost?: number; hwCost?: number }

// Вынесен на уровень модуля: компоненты нельзя создавать внутри рендера (static-components)
const Row = ({ label, value, bold, accent }: { label: string; value: string; bold?: boolean; accent?: boolean }) => (
  <div className={`flex items-center justify-between py-1.5 ${bold ? 'text-[15px] font-bold' : 'text-[13px]'} ${accent ? 'text-[#E1442E]' : 'text-[#111110]'}`}>
    <span className={bold ? '' : 'text-[#6b6b66]'}>{label}</span><span>{value}</span>
  </div>
)

export default function QuickCalcPage() {
  const router = useRouter()
  const [title, setTitle] = useState('')
  const [glass, setGlass] = useState('')
  const [hw, setHw] = useState('')
  const [margin, setMargin] = useState('40')
  const [tax, setTax] = useState('12')
  const [perSection, setPerSection] = useState('')
  const [sections, setSections] = useState('1')
  const [delivery, setDelivery] = useState('')
  const [lift, setLift] = useState('')
  const [cart, setCart] = useState<CartItem[]>([])

  // Бонус дизайнера (партнёрка) и скидки — на итог по всем изделиям.
  const [designer, setDesigner] = useState<0 | 10 | 15>(0)
  const [measureDiscount, setMeasureDiscount] = useState('')
  const [extraMode, setExtraMode] = useState<'pct' | 'sum'>('pct')
  const [extraVal, setExtraVal] = useState('')

  // Клиент — опционально: расчёт сохраняется и без него, но с ним попадёт в сделку.
  const [clientName, setClientName]   = useState('')
  const [clientPhone, setClientPhone] = useState('')
  // Пустые поля клиента берём из сделки AmoCRM; вписанное руками не перебиваем.
  const amo = useAmoLeadFromUrl(lead => {
    setClientName(v => v || lead.contactName)
    setClientPhone(v => v || lead.phone)
  })
  const amoLeadId = amo.lead?.id ?? null
  const [objectAddress, setObjectAddress] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveMsg, setSaveMsg] = useState<string | null>(null)
  const lastSavedSigRef = useRef('')   // сигнатура последнего сохранённого снимка — гард от дублей
  const parentCalcIdRef = useRef<number | null>(null)  // первичный расчёт (при пересчёте из карточки)
  const reopenDealIdRef = useRef<number | null>(null)  // сделка пересчёта — вторичный ложится в неё же

  // Список изделий, переданный со «Скана дизайн-проекта» — показываем справкой.
  const [scanRef, setScanRef] = useState('')
  useEffect(() => {
    try {
      const p = sessionStorage.getItem('quickcalc-prefill')
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (p) { setScanRef(p); sessionStorage.removeItem('quickcalc-prefill') }
    } catch { /* ignore */ }
  }, [])

  // Переоткрытие сохранённого расчёта: снимок из истории/сделки кладётся сюда,
  // здесь восстанавливаем все поля, чтобы можно было пересчитать, а не только смотреть.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('mglass_quick_reopen')
      if (!raw) return
      sessionStorage.removeItem('mglass_quick_reopen')
      const p = JSON.parse(raw) as Record<string, unknown>
      const s = (k: string) => p[k] != null ? String(p[k]) : undefined
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (Array.isArray(p.cart)) setCart(p.cart as CartItem[])
      const set = (v: string | undefined, f: (x: string) => void) => { if (v != null) f(v) }
      set(s('title'), setTitle); set(s('glass'), setGlass); set(s('hw'), setHw)
      set(s('margin'), setMargin); set(s('tax'), setTax)
      set(s('perSection'), setPerSection); set(s('sections'), setSections)
      set(s('delivery'), setDelivery); set(s('lift'), setLift)
      set(s('measureDiscount'), setMeasureDiscount); set(s('extraVal'), setExtraVal)
      set(s('clientName'), setClientName); set(s('clientPhone'), setClientPhone); set(s('objectAddress'), setObjectAddress)
      if (p.designer === 10 || p.designer === 15) setDesigner(p.designer)
      if (p.extraMode === 'pct' || p.extraMode === 'sum') setExtraMode(p.extraMode)
      // Контекст пересчёта: связь с первичным и сделкой (см. карточку /deal).
      parentCalcIdRef.current = validKpDealId(p.__parentCalcId) ? p.__parentCalcId : null
      reopenDealIdRef.current = reopenedKpDealId(p.__parentCalcId, p.__dealId)
    } catch { /* ignore */ }
  }, [])

  const glassCost = numOr(glass), hwCost = numOr(hw)
  const directCost = glassCost + hwCost
  const marginN = numOr(margin), taxN = numOr(tax)
  const fin = calcFinancialModel({ directCost, marginPercent: marginN, taxPercent: taxN })
  const productPrice = fin ? fin.basePrice : 0
  const installTotal = numOr(perSection) * numOr(sections)
  const deliveryN = numOr(delivery), liftN = numOr(lift)
  const total = productPrice + installTotal + deliveryN + liftN
  const denom = 1 - marginN / 100 - taxN / 100
  const curHasData = !!(title.trim() || directCost > 0 || total > 0)
  const grand = cart.reduce((s, c) => s + c.total, 0) + (curHasData ? total : 0)

  // Дизайнеру закладываем его % + 5% нам: выбрали 10% → накидываем 15% (10% дизайнеру,
  // 5% компании); 15% → 20%. Итог растёт на эту надбавку.
  const designerMarkupPct = designer > 0 ? designer + 5 : 0
  const designerMarkup = Math.round(grand * designerMarkupPct / 100)
  const grandWithDesigner = grand + designerMarkup
  const measureDisc = Math.min(grandWithDesigner, Math.max(0, numOr(measureDiscount)))
  const afterMeasure = grandWithDesigner - measureDisc
  const extraDisc = extraMode === 'pct'
    ? Math.round(afterMeasure * Math.max(0, numOr(extraVal)) / 100)
    : Math.min(afterMeasure, Math.max(0, numOr(extraVal)))
  const finalGrand = Math.max(0, afterMeasure - extraDisc)

  // ── cart ───────────────────────────────────────────────
  function addToCart() {
    if (!curHasData) return
    setCart(c => [...c, { title: title.trim() || 'Изделие', productPrice, installTotal, sections: numOr(sections), perSection: numOr(perSection), delivery: deliveryN, lift: liftN, total, glassCost, hwCost }])
    setTitle(''); setGlass(''); setHw(''); setPerSection(''); setSections('1'); setDelivery(''); setLift('')
  }
  const removeCart = (i: number) => setCart(c => c.filter((_, j) => j !== i))

  // Текущий состав: cart + незакоммиченное текущее изделие, если в нём есть данные.
  function currentList(): CartItem[] {
    const list: CartItem[] = [...cart]
    if (curHasData) list.push({ title: title.trim() || 'Изделие', productPrice, installTotal, sections: numOr(sections), perSection: numOr(perSection), delivery: deliveryN, lift: liftN, total, glassCost, hwCost })
    return list
  }

  async function toKp() {
    const list = currentList()
    if (!list.length) return
    // Расчёт, который менеджер понёс в КП, он точно считает настоящим — сохраняем
    // его в историю автоматически, без отдельного действия. Так история наполняется
    // сама на дошедших до клиента расчётах, а не зависит от привычки жать «Сохранить».
    await persistCalc({ silent: true })
    const content = kpFromQuick({
      cart: list, designer, measureDiscount, extraMode, extraVal,
      clientName, clientPhone,
    })
    if (!content) return
    const dealId = reopenDealIdRef.current
    try {
      sessionStorage.setItem('mglass_kp_prefill', JSON.stringify({
        ...content, ...(dealId ? { deal_id: dealId } : {}), ...(amoLeadId ? { amo_lead_id: amoLeadId } : {}),
      }))
    } catch {
      toast.error('Черновик КП не открыт', { detail: 'Браузер не смог передать расчёт. Попробуйте ещё раз.' })
      return
    }
    router.push('/kp')
  }

  // Единая точка сохранения в историю (calculations). Зовёт и кнопка (silent=false,
  // с сообщением), и переход в КП (silent=true, без шума). Раньше быстрый расчёт
  // нигде не сохранялся: посчитал → закрыл вкладку → всё пропало. Снимок всех
  // входных данных (+ cart) и итог ложатся в calculations, откуда расчёт можно
  // открыть и пересчитать.
  //
  // Гард по сигнатуре снимка: «Сохранить» + переход в КП по тем же данным не
  // создают дубль; повторный переход в КП без изменений — тоже. Изменил параметр —
  // сигнатура другая, сохранится новый расчёт (первичный остаётся).
  async function persistCalc({ silent }: { silent: boolean }): Promise<boolean> {
    const list = currentList()
    if (!list.length) { if (!silent) { setSaveMsg('Нечего сохранять'); setTimeout(() => setSaveMsg(null), 2500) } return false }
    const snapshot = {
      cart: list, title, glass, hw, margin, tax, perSection, sections,
      delivery, lift, designer, measureDiscount, extraMode, extraVal,
      clientName, clientPhone, objectAddress,
    }
    const sig = JSON.stringify(snapshot) + '|' + finalGrand
    if (sig === lastSavedSigRef.current) { if (!silent) { setSaveMsg('Уже сохранено ✓'); setTimeout(() => setSaveMsg(null), 2500) } return true }
    if (!silent) { setSaving(true); setSaveMsg(null) }
    try {
      const { saveCalculation } = await import('@/lib/saveCalculation')
      const label = list.length === 1 ? list[0].title : `Быстрый расчёт (${list.length} изд.)`
      // Себестоимость — по всей сохраняемой корзине; у позиции из старой корзины её нет —
      // тогда прибыль не известна, и в запись идёт 0, а не цена целиком.
      const materialsCost = list.every(c => c.glassCost != null && c.hwCost != null)
        ? list.reduce((s, c) => s + (c.glassCost as number) + (c.hwCost as number), 0)
        : null
      const saved = savedProfit(finalGrand, materialsCost, taxN) ?? { profit: 0, margin: 0 }
      const res = await saveCalculation({
        product_type: 'quick',
        input_data: snapshot,
        cost_breakdown: { directCost, productPrice, installTotal, delivery: deliveryN, lift: liftN, materialsCost },
        financial_breakdown: { marginPct: marginN, taxPct: taxN, designerMarkupPct, measureDisc, extraDisc, grand, finalGrand },
        base_price: grand,
        // Колонка — проценты; рубли скидок лежат в financial_breakdown.
        discount: discountPercentOf(measureDisc + extraDisc, grandWithDesigner),
        partner_percent: 0,
        final_price: finalGrand,
        margin: saved.margin,
        profit: saved.profit,
        client_text: [label, objectAddress && `Адрес: ${objectAddress}`].filter(Boolean).join(' · '),
        client_name: clientName.trim() || undefined,
        client_phone: clientPhone.trim() || undefined,
        // Связь первичный→вторичный: пересчёт из карточки помнит родителя.
        parent_calc_id: parentCalcIdRef.current ?? undefined,
        ...(amoLeadId ? { amo_lead_id: amoLeadId } : {}),
      })
      const ok = !!(res && 'id' in res && res.id)
      if (!ok) {
        const reason = res && 'error' in res ? res.error! : 'Не удалось сохранить'
        if (!silent) setSaveMsg(reason)
        toast.error('Расчёт не сохранён', {
          detail: silent
            ? `${reason}. КП открыто с этими данными, но в «Расчётах» этого расчёта нет.`
            : `${reason}. Данные остались в форме — нажмите «Сохранить расчёт» ещё раз.`,
        })
        return false
      }
      lastSavedSigRef.current = sig
      const newId = (res as { id: number }).id
      const link = await linkToDeal(newId)
      if (link.kind === 'failed') reportLinkFailure(newId, link)
      if (!silent) setSaveMsg(
        link.kind === 'attached' ? 'Сохранено ✓ — расчёт в сделке (вкладка «Расчёты») и в общем списке «Расчёты». КП — кнопкой «Сформировать КП»'
        : link.kind === 'created' ? 'Сохранено, заведена сделка ✓ — расчёт в ней и в «Расчётах». КП — кнопкой «Сформировать КП»'
        : link.kind === 'amo' ? `Сохранено ✓ — расчёт в сделке AmoCRM №${link.leadId} (её строка на «Сделки в AmoCRM») и в «Расчётах». КП — кнопкой «Сформировать КП»`
        : link.kind === 'ambiguous' ? 'Сохранено в «Расчёты» ✓ — в сделку не положен: такой телефон уже есть в сделках. Расчёт ждёт в «Мой день» → «Расчёты без клиента»'
        : link.kind === 'failed' ? 'Расчёт сохранён в «Расчёты», но в сделку не попал — подробности в сообщении внизу'
        : 'Сохранено в «Расчёты» ✓ — КП делается кнопкой «Сформировать КП»')
      return true
    } catch {
      if (!silent) setSaveMsg('Не удалось сохранить')
      toast.error('Расчёт не сохранён', { detail: `${NETWORK_ERROR}. Данные остались в форме — нажмите «Сохранить расчёт» ещё раз.` })
      return false
    } finally {
      if (!silent) { setSaving(false); setTimeout(() => setSaveMsg(null), 4000) }
    }
  }

  // Привязка к сделке — отдельный запрос после сохранения. Его сбой не отменяет
  // сохранение, но человек должен узнать, что расчёта в сделке нет.
  async function linkToDeal(calcId: number): Promise<DealLink> {
    const dealId = reopenDealIdRef.current
    if (dealId) {
      // Пересчёт из карточки — тот же объект: кладём вторичный в ту же сделку,
      // не спрашивая (человек уже выбрал объект, открыв карточку).
      try {
        const r = await fetch(`/api/deals/${dealId}/attach`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ calc_id: calcId }),
        })
        return r.ok ? { kind: 'attached', dealId } : { kind: 'failed', reason: await responseError(r), dealId }
      } catch { return { kind: 'failed', reason: NETWORK_ERROR, dealId } }
    }
    // Сделка AmoCRM: связь уже записана в самом расчёте, своей сделки не заводим.
    if (amoLeadId) return { kind: 'amo', leadId: amoLeadId }
    if (!clientPhone.trim() && !objectAddress.trim()) return { kind: 'none' }
    // Новый расчёт с телефоном/адресом: сервер решает создать/спросить/осиротеть
    // (/api/deals/ensure). Создание ≠ склейка — молча только новый объект.
    try {
      const r = await fetch('/api/deals/ensure', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ calc_id: calcId, client_name: clientName.trim(), phone: clientPhone.trim(), address: objectAddress.trim() }),
      })
      if (!r.ok) return { kind: 'failed', reason: await responseError(r), dealId: null }
      const er = await r.json().catch(() => null) as { created?: boolean; dealId?: number; ambiguous?: boolean } | null
      if (er?.created && er.dealId) return { kind: 'created', dealId: er.dealId }
      return er?.ambiguous ? { kind: 'ambiguous' } : { kind: 'none' }
    } catch { return { kind: 'failed', reason: NETWORK_ERROR, dealId: null } }
  }

  function reportLinkFailure(calcId: number, link: Extract<DealLink, { kind: 'failed' }>) {
    toast.error(link.dealId ? 'Расчёт сохранён, но не положен в сделку' : 'Расчёт сохранён, но сделка не заведена', {
      detail: `${link.reason}. Расчёт лежит в «Расчётах» и в «Мой день» → «Расчёты без клиента»; в карточке сделки его нет.`,
      action: {
        label: 'Повторить',
        onClick: async () => {
          const again = await linkToDeal(calcId)
          if (again.kind === 'failed') reportLinkFailure(calcId, again)
          else if (again.kind === 'attached' || again.kind === 'created') {
            toast.success(again.kind === 'created' ? 'Сделка заведена, расчёт в ней' : 'Расчёт положен в сделку', {
              action: { label: 'Открыть сделку', onClick: () => router.push(`/deal/${again.dealId}`) },
            })
          } else toast.info('Расчёт в «Расчётах», в сделку не положен', {
            detail: again.kind === 'ambiguous' ? 'Такой телефон уже есть в сделках. Расчёт ждёт в «Мой день» → «Расчёты без клиента».' : undefined,
          })
        },
      },
    })
  }
  const saveQuick = () => persistCalc({ silent: false })

  return (
    <div className="min-h-screen bg-[#f5f5f3] p-6">
      <div className="max-w-4xl mx-auto">
        <div className="mb-5">
          <h1 className="text-[18px] font-semibold text-[#111110]">Быстрый расчёт</h1>
          <p className="text-[12px] text-[#9a9a95] mt-0.5">Прозрачный расчёт по формуле: себестоимость → рекомендованная цена. Можно добавить несколько изделий.</p>
        </div>
        <AmoLeadBanner state={amo} />

        <div className="grid grid-cols-1 md:grid-cols-[1fr_360px] gap-4 items-start">
          <div className="space-y-4">
            {scanRef && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
                <div className="flex items-center justify-between mb-1">
                  <p className="text-[11px] font-bold uppercase tracking-widest text-amber-700">📐 Из скана дизайн-проекта</p>
                  <button onClick={() => setScanRef('')} className="text-[12px] text-amber-700 hover:text-amber-900">✕ Скрыть</button>
                </div>
                <pre className="text-[12px] whitespace-pre-wrap font-sans text-[#6b6b66] max-h-52 overflow-y-auto">{scanRef}</pre>
                <p className="text-[11px] text-amber-700 mt-1.5">Считай изделия по одному: впиши себестоимость — список останется здесь для сверки.</p>
              </div>
            )}

            {/* Изделие */}
            <div className="bg-white border border-[#e4e4e0] rounded-xl p-4">
              <p className="text-[13px] font-semibold text-[#111110] mb-3">Изделие</p>
              <div className="mb-3"><label className={L}>Наименование</label>
                <input className={I} value={title} onChange={e => setTitle(e.target.value)} placeholder="Зеркало с подсветкой / Душевая перегородка…" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={L}>Себестоимость стекла/зеркала, ₽</label><input className={I} value={glass} onChange={e => setGlass(e.target.value)} placeholder="почём для M-Glass" /></div>
                <div><label className={L}>Себестоимость фурнитуры, ₽</label><input className={I} value={hw} onChange={e => setHw(e.target.value)} placeholder="0 если нет" /></div>
                <div><label className={L}>Маржа, %</label><input className={I} value={margin} onChange={e => setMargin(e.target.value)} /></div>
                <div><label className={L}>Налог, %</label><input className={I} value={tax} onChange={e => setTax(e.target.value)} /></div>
              </div>
              {denom <= 0 && <p className="text-[12px] text-red-600 mt-2">Маржа + налог ≥ 100% — формула не считается.</p>}
            </div>

            <div className="bg-white border border-[#e4e4e0] rounded-xl p-4">
              <p className="text-[13px] font-semibold text-[#111110] mb-3">Работы и логистика</p>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={L}>Монтаж за секцию, ₽</label><input className={I} value={perSection} onChange={e => setPerSection(e.target.value)} placeholder="0 если нет" /></div>
                <div><label className={L}>Количество секций</label><input className={I} value={sections} onChange={e => setSections(e.target.value)} /></div>
                <div><label className={L}>Доставка, ₽</label><input className={I} value={delivery} onChange={e => setDelivery(e.target.value)} placeholder="стандартная" /></div>
                <div><label className={L}>Подъём, ₽</label><input className={I} value={lift} onChange={e => setLift(e.target.value)} placeholder="0 = не считается" /></div>
              </div>
            </div>

            {/* Клиент — опционально и ВСЕГДА на виду (раньше поля прятались до появления
                цены, и расчёт уходил осиротевшим). С телефоном/адресом расчёт привяжется
                к сделке; обязательным не делаем — чтобы поймать расчёт «на бегу». */}
            <div className="bg-white border border-[#e4e4e0] rounded-xl p-4">
              <p className="text-[13px] font-semibold text-[#111110] mb-3">Клиент <span className="text-[11px] font-normal text-[#9a9a95]">— необязательно, но с ним расчёт попадёт в сделку</span></p>
              <div className="grid grid-cols-1 gap-3">
                <div><label className={L}>Имя</label><input className={I} value={clientName} onChange={e => setClientName(e.target.value)} placeholder="Клиент" /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className={L}>Телефон</label><input className={I} value={clientPhone} onChange={e => setClientPhone(e.target.value)} placeholder="+7…" inputMode="tel" /></div>
                  <div><label className={L}>Адрес объекта</label><input className={I} value={objectAddress} onChange={e => setObjectAddress(e.target.value)} placeholder="улица, квартира" /></div>
                </div>
              </div>
            </div>

            {/* Корзина изделий */}
            {cart.length > 0 && (
              <div className="bg-white border border-[#e4e4e0] rounded-xl p-4">
                <p className="text-[13px] font-semibold text-[#111110] mb-2">Изделия в расчёте ({cart.length})</p>
                <div className="divide-y divide-[#f5f5f3]">
                  {cart.map((c, i) => (
                    <div key={i} className="flex items-center justify-between py-2 text-[13px]">
                      <span className="text-[#111110]">{c.title}</span>
                      <span className="flex items-center gap-3">
                        <span className="font-semibold">{RUB(c.total)} ₽</span>
                        <button onClick={() => removeCart(i)} className="text-[#c4c4be] hover:text-red-500">✕</button>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Результат */}
          <div className="bg-white border border-[#e4e4e0] rounded-xl p-4 md:sticky md:top-4">
            <p className="text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest mb-2">Текущее изделие</p>
            <Row label="Себестоимость (стекло + фурнитура)" value={`${RUB(directCost)} ₽`} />
            <div className="text-[11px] text-[#9a9a95] pb-1.5 leading-snug">
              {RUB(directCost)} ÷ (1 − {marginN}% − {taxN}%) = <b className="text-[#111110]">{RUB(productPrice)} ₽</b>
            </div>
            <Row label="Цена изделия" value={`${RUB(productPrice)} ₽`} />
            {installTotal > 0 && <Row label={`Монтаж (${numOr(sections)} × ${RUB(numOr(perSection))})`} value={`${RUB(installTotal)} ₽`} />}
            {deliveryN > 0 && <Row label="Доставка" value={`${RUB(deliveryN)} ₽`} />}
            {liftN > 0 && <Row label="Подъём" value={`${RUB(liftN)} ₽`} />}
            <div className="border-t border-[#f0f0ec] my-1" />
            <Row label="Сумма изделия" value={`${RUB(total)} ₽`} bold />

            <button onClick={addToCart} disabled={!curHasData}
              className="w-full mt-3 px-4 py-2 bg-white border border-[#111110] text-[#111110] text-[13px] font-semibold rounded-lg hover:bg-[#f5f5f3] disabled:opacity-40">
              + Добавить изделие
            </button>

            {(cart.length > 0 || curHasData) && (
              <>
                <div className="border-t-2 border-[#111110] mt-3 mb-1" />
                <Row label={`Сумма${cart.length ? ` (${cart.length + (curHasData ? 1 : 0)} изд.)` : ''}`} value={`${RUB(grand)} ₽`} bold />

                {/* Бонус дизайнера (партнёрка) */}
                <div className="mt-3 pt-3 border-t border-[#e4e4e0]">
                  <label className="block text-[10px] font-semibold text-[#9a9a95] uppercase tracking-widest mb-1">Бонус дизайнера</label>
                  <div className="flex bg-[#efefec] rounded-lg p-[3px] gap-[2px]">
                    {([[0, 'Без дизайнера'], [10, 'Дизайнер 10%'], [15, 'Дизайнер 15%']] as const).map(([v, l]) => (
                      <button key={v} onClick={() => setDesigner(v)}
                        className={`flex-1 text-[12px] font-medium rounded-md py-1.5 ${designer === v ? 'bg-white shadow-sm text-[#111110]' : 'text-[#9a9a95]'}`}>{l}</button>
                    ))}
                  </div>
                  {designer > 0 && (
                    <Row label={`Надбавка +${designerMarkupPct}% (дизайнеру ${designer}%, нам 5%)`} value={`+${RUB(designerMarkup)} ₽`} />
                  )}
                </div>

                {/* Скидки */}
                <div className="mt-3 pt-3 border-t border-[#e4e4e0] space-y-2">
                  <div className="flex items-center gap-2">
                    <label className="text-[12px] text-[#6b6b66] flex-1">Скидка замера, ₽</label>
                    <input value={measureDiscount} onChange={e => setMeasureDiscount(e.target.value)} placeholder="0"
                      className="w-28 bg-white border border-[#e4e4e0] rounded-lg px-2 py-1 text-[13px] font-mono text-right outline-none focus:border-[#111110]" />
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-[12px] text-[#6b6b66] flex-1">Доп. скидка</label>
                    <div className="flex bg-[#efefec] rounded-lg p-[2px] gap-[2px]">
                      {([['pct', '%'], ['sum', '₽']] as const).map(([v, l]) => (
                        <button key={v} onClick={() => setExtraMode(v)}
                          className={`text-[12px] font-medium rounded-md px-2.5 py-1 ${extraMode === v ? 'bg-white shadow-sm text-[#111110]' : 'text-[#9a9a95]'}`}>{l}</button>
                      ))}
                    </div>
                    <input value={extraVal} onChange={e => setExtraVal(e.target.value)} placeholder="0"
                      className="w-24 bg-white border border-[#e4e4e0] rounded-lg px-2 py-1 text-[13px] font-mono text-right outline-none focus:border-[#111110]" />
                  </div>
                  {measureDisc > 0 && <Row label="Скидка замера" value={`−${RUB(measureDisc)} ₽`} />}
                  {extraDisc > 0 && <Row label={`Доп. скидка${extraMode === 'pct' ? ` (${numOr(extraVal)}%)` : ''}`} value={`−${RUB(extraDisc)} ₽`} />}
                </div>

                <div className="border-t-2 border-[#111110] mt-3 mb-1" />
                <Row label={`К оплате${cart.length ? ` (${cart.length + (curHasData ? 1 : 0)} изд.)` : ''}`} value={`${RUB(finalGrand)} ₽`} bold accent />
              </>
            )}

            <div className="grid grid-cols-2 gap-2 mt-3">
              <button onClick={saveQuick} disabled={grand <= 0 || saving}
                className="px-4 py-2.5 border border-[#111110] text-[#111110] text-[13px] font-semibold rounded-lg hover:bg-[#f0f0ec] disabled:opacity-50">
                {saving ? 'Сохраняю…' : '💾 Сохранить расчёт'}
              </button>
              <button onClick={toKp} disabled={grand <= 0}
                className="px-4 py-2.5 bg-[#111110] text-white text-[13px] font-semibold rounded-lg hover:bg-[#2a2a28] disabled:opacity-50">
                Сформировать КП →
              </button>
            </div>
            {saveMsg ? (
              <p className={`mt-2 text-center text-[13px] font-semibold rounded-lg px-3 py-2 ${
                saveMsg.includes('✓')
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border border-amber-200'
              }`}>
                {saveMsg}
              </p>
            ) : (
              <p className="text-[11px] text-[#9a9a95] mt-2 text-center">
                Сохранение кладёт расчёт в «Расчёты». КП из него делает соседняя кнопка — или «Сформировать КП» в самом расчёте
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
