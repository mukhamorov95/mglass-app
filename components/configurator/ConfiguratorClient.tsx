'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Partition3DView, type PickedNode, type CaptureFn } from '@/components/configurator/Partition3DView'
import { MountingScheme } from '@/components/configurator/MountingScheme'
import { FINISHES, type FinishId } from '@/lib/configurator/catalog'
import { M_MODELS, getModel, doorAttachment, type MModel } from '@/lib/configurator/arrangement'
import { buildFromModel, M1_TRAY_DEPTH_DEFAULT, type MDims, type GlassTint, type HardwareChoice, type MVariant } from '@/components/configurator/scene/assembly'
import { computeQuantities, totalMeters, HARDWARE_LABEL } from '@/lib/configurator/pricing'
import { ROLE_META, isRole } from '@/lib/configurator/kit'
import type { KitPriceResult, KitChoices } from '@/lib/configurator/kit'
import type { SmetaQuote } from '@/lib/configurator/smetaQuote'
import type { QuoteAdvice } from '@/lib/configurator/quoteContract'
import type { KpConfig } from '@/lib/kp/configurator'
import { postToParent } from '@/lib/configurator/embedParent'

type Quote = { full: boolean; price?: KitPriceResult; smeta?: SmetaQuote; advice?: QuoteAdvice[]; total?: number; clientFrom?: number; turnkeyFrom?: number; complete?: boolean }

// Фотографии моделей общие с «Расчётом» менеджера (public/models). Второй набор
// картинок для сайта разошёлся бы с первым на первой же замене.
const MODEL_PHOTO = new Set(['М1', 'М2', 'М4', 'М7', 'М8', 'М9', 'М10', 'М11', 'М12'])
const photoSlug = (code: string) => code.replace('М', 'M').toLowerCase()

const THICKNESS = 8   // душевые — только 8 мм закалённое

// Тип/цвет стекла (тон в 3D через MeshTransmissionMaterial).
type GlassType = { id: string; label: string; swatch: string; tint: GlassTint }
// Прозрачное и осветлённое НЕ красят поверхность: цвет поверхности лёг бы ровным
// тоном на всё полотно (стекло читалось матово-зелёным). Зелёный набирается длиной
// пути через attenuation — на просвет 8 мм его почти нет, на кромке он есть.
const GLASS_TYPES: GlassType[] = [
  { id: 'clear',    label: 'Прозрачное М1',              swatch: '#cfe3d3', tint: { color: '#ffffff', attenuation: '#b8d8c4', distance: 3.5 } },
  { id: 'crystal',  label: 'Осветлённое Crystal Vision', swatch: '#dfeaf6', tint: { color: '#ffffff', attenuation: '#cfe4f2', distance: 6.0 } },
  { id: 'bronze',   label: 'Тонированная бронза',        swatch: '#b0895c', tint: { color: '#d6bd97', attenuation: '#7a5836', distance: 1.2 } },
  { id: 'graphite', label: 'Тонированная графит',        swatch: '#7f858b', tint: { color: '#b9bec4', attenuation: '#4f555d', distance: 1.1 } },
]

// Тариф: бюджет — узкий набор цветов фурнитуры; премиум — все.
type Tier = 'budget' | 'premium'
const BUDGET_FINISHES = new Set(['chrome', 'black', 'white'])
const finishesFor = (t: Tier) => t === 'budget' ? FINISHES.filter(f => BUDGET_FINISHES.has(f.id)) : FINISHES

const mid = ([a, b]: [number, number]) => Math.round((a + b) / 200) * 100
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

function defaultsFor(m: MModel): MDims {
  return {
    width: mid(m.constraints.width),
    height: Math.min(2000, m.constraints.height[1]),
    width2: m.constraints.needsWidth2 && m.constraints.width2 ? mid(m.constraints.width2) : undefined,
    doorWidth: m.constraints.doorWidth ? 600 : undefined,
  }
}

// Размер: слайдер + ручной ввод в мм. Ввод — через ЧЕРНОВИК-строку: пока клиент печатает,
// значение не зажимаем (иначе «600» после первой цифры становится clamp(6)=min). Зажим на
// blur/Enter, Escape сбрасывает, focus выделяет всё. Слайдер сразу даёт валидное значение.
function Field({ label, value, min, max, step = 10, onChange }: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const shown = draft ?? String(value)
  const commit = (raw: string) => {
    const n = Number(raw)
    onChange(clamp(Number.isFinite(n) && raw.trim() !== '' ? n : value, min, max))
    setDraft(null)
  }
  return (
    <div>
      <div className="flex justify-between items-center mb-1.5">
        <label className="text-[11px] font-semibold text-[#8a8a85] uppercase tracking-widest">{label}</label>
        <div className="flex items-center gap-1">
          <input type="text" inputMode="decimal" value={shown}
            onFocus={e => e.currentTarget.select()}
            onChange={e => setDraft(e.target.value)}
            onBlur={e => commit(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') { commit(e.currentTarget.value); e.currentTarget.blur() }
              else if (e.key === 'Escape') { setDraft(null); e.currentTarget.blur() }
            }}
            className="w-[68px] text-right text-[13px] font-mono text-[#111110] border border-[#e4e4e0] rounded-md px-1.5 py-0.5 focus:border-[#111110] outline-none" />
          <span className="text-[11px] text-[#9a9a95]">мм</span>
        </div>
      </div>
      <input type="range" min={min} max={max} step={step} value={value}
        onChange={e => onChange(Number(e.target.value))} className="w-full accent-[#111110]" />
    </div>
  )
}

function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="text-[13px] flex justify-between py-1">
      <span className={muted ? 'text-[#9a9a95]' : 'text-[#4b4b47]'}>{label}</span>
      <span className={`font-mono ${muted ? 'text-[#6b6b66]' : 'text-[#111110]'}`}>{value}</span>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white border border-[#e4e4e0] rounded-xl p-4">
      <p className="text-[11px] font-semibold uppercase tracking-widest text-[#8a8a85] mb-3">{title}</p>
      {children}
    </div>
  )
}

// Клиентский визуализатор на 9 моделях М1–М12 (раскладка — lib/configurator/arrangement).
// Раскладка экрана: модель (сворачивается) слева · 3D по центру (sticky, всегда виден) ·
// габариты/стекло/цвет + спецификация + цена справа. variant='embed' — публичный виджет.
export function ConfiguratorClient({ variant = 'internal', initialModel, initial, onSaveVariant }: {
  variant?: 'internal' | 'embed'
  initialModel?: string      // пришли из карточки вида — модель уже выбрана
  // КП по ссылке: конфигуратор открывается на размерах и комплектации из КП, а вместо
  // заявки клиент сохраняет свой вариант (цену посчитает сервер).
  initial?: KpConfig | null
  onSaveVariant?: (config: KpConfig) => Promise<boolean>
}) {
  const embed = variant === 'embed'
  const startModel = initial?.model ?? initialModel ?? 'М7'
  const [code, setCode] = useState<string>(startModel)
  const [dims, setDims] = useState<MDims>(() => initial?.dims ?? defaultsFor(getModel(startModel)))
  const [tier, setTier] = useState<Tier>(initial?.tier ?? 'budget')
  const [finishId, setFinishId] = useState<FinishId>((initial?.finishId as FinishId | undefined) ?? 'chrome')
  const [glassId, setGlassId] = useState<string>(initial?.glassType ?? 'clear')
  const [modelOpen, setModelOpen] = useState(true)
  // Виджет на сайте ведёт клиента так же, как «Расчёт» ведёт менеджера: сначала
  // выбор модели крупными карточками, потом отдельный экран сборки. Одним экраном
  // человек с улицы видит сразу всё и не понимает, с чего начать.
  const [screen, setScreen] = useState<'models' | 'build'>(variant === 'embed' && !initialModel && !initial ? 'models' : 'build')
  const [doorOpen, setDoorOpen] = useState(true)
  const [sent, setSent] = useState(false)
  // Заявка (Ш3): телефон обязателен — без него менеджеру некуда звонить, и раньше кнопка
  // писала «отправлена», ничего не отправив. website — скрытое поле: его заполняет только бот.
  const [leadForm, setLeadForm] = useState<{ open: boolean; name: string; phone: string; website: string; sending: boolean; error: string | null }>(
    { open: false, name: '', phone: '', website: '', sending: false, error: null })
  const [kitChoices, setKitChoices] = useState<KitChoices | null>(null)
  const [choice, setChoice] = useState<Record<string, string>>(initial?.choice ?? {})       // роль → itemId позиции
  const [qtyChoice, setQtyChoice] = useState<Record<string, number>>(initial?.qtyChoice ?? {}) // роль → количество (петли 2/3)
  const [hingesPerDoor, setHingesPerDoor] = useState<number | null>(initial?.hingesPerDoor ?? null) // клиент добавил петлю по подсказке
  const [m1var, setM1var] = useState<MVariant>(initial?.variant ?? { mount: 'perp90', profileFrame: 'partial' })
  const [variantSave, setVariantSave] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const leadRef = useRef<HTMLDivElement>(null)
  const [project, setProject] = useState<{ state: 'idle' | 'saving' | 'error' } | { state: 'saved'; url: string; copied: boolean; key: string }>({ state: 'idle' })
  // Разметка (только внутренний режим): клик по детали → что это за узел и чем он нарисован.
  const [picked, setPicked] = useState<PickedNode | null>(null)
  // R7 · Кадр на печать: тот же вид, но в высоком разрешении — для КП и каталога.
  const captureApi = useRef<CaptureFn | null>(null)
  const holdCapture = useCallback((fn: CaptureFn | null) => { captureApi.current = fn }, [])
  const [shooting, setShooting] = useState(false)
  // Строка комплекта, подсвеченная в сцене (клик по строке цены → деталь загорается).
  const [pickedRole, setPickedRole] = useState<string | null>(null)
  // Кадр на печать: сцена та же, разрешение выше в 4 раза. Без AI и без оплаты за
  // картинку — то же изделие, тот же ракурс, просто больше пикселей.
  async function shootPrintFrame() {
    if (!captureApi.current || shooting) return
    setShooting(true)
    try {
      const url = await captureApi.current(1)
      const a = document.createElement('a')
      a.href = url
      a.download = `mglass-${code}-${dims.width}x${dims.height}.png`
      a.click()
    } finally {
      setShooting(false)
    }
  }

  // Фотореалистичный кадр: скриншот сцены → сервер (Gemini img2img) → журнальный рендер.
  const sceneRef = useRef<HTMLDivElement>(null)
  const [photo, setPhoto] = useState<{ loading: boolean; image?: string; error?: string } | null>(null)
  const isM1 = code === 'М1'
  const mVariant = useMemo<MVariant>(() => (isM1 ? m1var : {}), [isM1, m1var])

  const finishOptions = finishesFor(tier)
  function changeTier(t: Tier) {
    setTier(t)
    const opts = finishesFor(t)
    if (!opts.some(f => f.id === finishId)) setFinishId(opts[0].id as FinishId)
  }

  const model = getModel(code)
  const finish = FINISHES.find(f => f.id === finishId) ?? FINISHES[0]
  // Как лист конструктора (заказ 0245) — по умолчанию; 3D — по клику.
  const [view, setView] = useState<'scheme' | '3d'>('scheme')
  const glass = GLASS_TYPES.find(g => g.id === glassId) ?? GLASS_TYPES[0]

  function changeModel(c: string) {
    setCode(c)
    setHingesPerDoor(null)
    if (embed) setScreen('build')
    setDims(defaultsFor(getModel(c)))
    setM1var({ mount: 'perp90', profileFrame: 'partial' })
    setPicked(null)
    setModelOpen(false)   // выбрал → сворачиваем список, освобождаем экран
  }
  const setD = <K extends keyof MDims>(k: K, v: MDims[K]) => setDims(d => ({ ...d, [k]: v }))

  const assembly = useMemo(() => buildFromModel(model, dims, THICKNESS, true, {}, mVariant), [model, dims, mVariant])
  const quantities = useMemo(() => computeQuantities(assembly, THICKNESS), [assembly])

  // Варианты по КОМПЛЕКТУ модели: позиции по ролям (★ первой) + допустимые количества.
  // Себестоимости нет. Зависит от модели/тарифа/варианта/размеров (набор ролей от геометрии).
  useEffect(() => {
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      fetch('/api/configurator/options', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctrl.signal,
        body: JSON.stringify({ model: code, dims, thickness: THICKNESS, tier, variant: mVariant }),
      }).then(r => (r.ok ? r.json() : null)).then((d: KitChoices | null) => {
        if (!d) return
        setKitChoices(d)
        setChoice(prev => {
          const next = { ...prev }
          for (const v of d.variants) if (!v.options.some(o => o.itemId === next[v.role])) {
            const primary = v.options.find(o => o.primary) ?? v.options[0]
            if (primary) next[v.role] = primary.itemId
          }
          return next
        })
        setQtyChoice(prev => {
          const next = { ...prev }
          for (const qn of d.quantities) if (!qn.options.includes(next[qn.role])) next[qn.role] = qn.def
          return next
        })
      }).catch(() => {})
    }, 250)
    return () => { clearTimeout(t); ctrl.abort() }
  }, [code, tier, mVariant, dims])
  // выбранная позиция → shape для 3D (петля/ручка)
  const hwChoice = useMemo<HardwareChoice>(() => {
    // Выбрал клиент — его форма; не выбирал — та, что стоит в комплекте модели.
    // Раньше второго не было: у роли без выбора форма не доходила до 3D, и вместо
    // заведённого Верой кноба рисовалась скоба по умолчанию.
    const shapeOf = (role: string) =>
      kitChoices?.variants.find(v => v.role === role)?.options.find(o => o.itemId === choice[role])?.shape
      ?? kitChoices?.forms.find(f => f.role === role)?.shape
    return { hinge: shapeOf('hinge'), handle: shapeOf('handle') }
  }, [kitChoices, choice])

  // Цена — с СЕРВЕРА (себестоимость не уходит в браузер). Спецификация — мгновенно на клиенте.
  const [quote, setQuote] = useState<Quote | null>(null)
  useEffect(() => {
    const ctrl = new AbortController()
    const id = setTimeout(() => {
      fetch('/api/configurator/quote', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctrl.signal,
        body: JSON.stringify({ model: code, dims, thickness: THICKNESS, tier, glassType: glassId, finishId, choice, qtyChoice, variant: mVariant, withDelivery: false, ...(hingesPerDoor ? { hingesPerDoor } : {}) }),
      }).then(r => (r.ok ? r.json() : null)).then(q => { if (q) setQuote(q) }).catch(() => {})
    }, 250)
    return () => { clearTimeout(id); ctrl.abort() }
  }, [code, dims, tier, glassId, finishId, choice, qtyChoice, mVariant, hingesPerDoor])
  const price = quote?.price ?? null
  const smeta = quote?.smeta ?? null
  const advice = quote?.advice ?? []
  // Цена клиенту — сметчиком от ИП при цели маржи (решение владельца 08.12.2026).
  const clientFrom = quote?.clientFrom ?? (smeta?.priceTarget != null ? Math.ceil(smeta.priceTarget / 100) * 100 : null)
  const turnkeyFrom = quote?.turnkeyFrom ?? null
  const att = doorAttachment(model)
  const rub = (n: number) => `${n.toLocaleString('ru-RU')} ₽`
  const c = model.constraints

  // Кадр WebGL-сцены → сервер. preserveDrawingBuffer включён, frameloop always —
  // в canvas всегда свежий кадр, поэтому берём его напрямую (JPEG, чтобы влезть в лимит тела).
  async function makePhoto() {
    const canvas = sceneRef.current?.querySelector('canvas')
    if (!canvas) { setPhoto({ loading: false, error: 'Сцена ещё не загрузилась' }); return }
    setPhoto({ loading: true })
    try {
      const shot = canvas.toDataURL('image/jpeg', 0.92)
      const res = await fetch('/api/configurator/photoreal', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image: shot,
          config: {
            model: `${model.code} ${model.name}`, width: dims.width, height: dims.height,
            glass: glass.label, finish: finish.label, finishId: finish.id,
          },
        }),
      })
      const d = await res.json().catch(() => null)
      if (!res.ok || !d?.image) { setPhoto({ loading: false, error: d?.error ?? 'Не удалось создать вид' }); return }
      setPhoto({ loading: false, image: d.image })
    } catch {
      setPhoto({ loading: false, error: 'Не удалось создать вид' })
    }
  }

  // Виджет сообщает свою высоту наружу: сайт не знает заранее, сколько места
  // займёт сетка из девяти карточек и сколько — экран сборки. Без этого рамка
  // фиксированной высоты режет содержимое и внутри неё появляется своя прокрутка.
  useEffect(() => {
    if (!embed || typeof window === 'undefined') return
    const post = () => {
      const h = Math.ceil(document.documentElement.scrollHeight)
      postToParent({ type: 'mglass-embed-height', height: h })
    }
    post()
    const ro = new ResizeObserver(post)
    ro.observe(document.body)
    return () => ro.disconnect()
  }, [embed, screen, code])

  async function sendLead() {
    if ((leadForm.phone.match(/\d/g) ?? []).length < 10) { setLeadForm(f => ({ ...f, error: 'Укажите телефон' })); return }
    const config = {
      model: model.code, name: model.name, dims, thickness: THICKNESS, tier,
      glass: { id: glass.id, label: glass.label },
      finish: { id: finish.id, label: finish.label },
      glassAreaM2: quantities.glassM2, sections: quantities.sections,
      choice, qtyChoice, variant: mVariant, ...(hingesPerDoor ? { hingesPerDoor } : {}),
      priceFrom: clientFrom ?? 0, priceProduct: clientFrom ?? 0, priceTurnkey: turnkeyFrom ?? 0,
    }
    setLeadForm(f => ({ ...f, sending: true, error: null }))
    try {
      const r = await fetch('/api/configurator/lead', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: leadForm.name, phone: leadForm.phone, website: leadForm.website, consent: true,
          source: 'configurator-3d', context: document.referrer || 'shower-embed', config,
        }),
      })
      const d = await r.json().catch(() => null) as { error?: string } | null
      if (!r.ok) { setLeadForm(f => ({ ...f, sending: false, error: d?.error ?? 'Не отправилось — попробуйте ещё раз' })); return }
    } catch {
      setLeadForm(f => ({ ...f, sending: false, error: 'Не отправилось — проверьте интернет' })); return
    }
    // Сообщение родительскому окну — для аналитики Tilda; доставка заявки — запрос выше.
    postToParent({ type: 'mglass-shower-config' as const, config })
    setSent(true)
  }

  // ЭКРАН 1 (только виджет): какая душевая. Ничего лишнего — тариф и девять типов.
  if (embed && screen === 'models') {
    return (
      <div className="w-full px-4 py-5">
        <div className="inline-flex rounded-lg border border-[#e4e4e0] overflow-hidden text-[13px] font-medium mb-4">
          <button onClick={() => changeTier('budget')}
            className={`px-5 py-2 ${tier === 'budget' ? 'bg-[#111110] text-white' : 'bg-white text-[#4b4b47]'}`}>Бюджет</button>
          <button onClick={() => changeTier('premium')}
            className={`px-5 py-2 ${tier === 'premium' ? 'bg-[#111110] text-white' : 'bg-white text-[#4b4b47]'}`}>Премиум</button>
        </div>
        <p className="text-[13px] text-[#8a8a85] mb-4">Выберите тип конструкции — дальше зададите размеры и увидите цену.</p>
        {/* Конструкцию выбирают глазами: сначала картинка, потом название. Портретная
            ячейка под соотношение рендера — видно изделие целиком, а не полоску стекла. */}
        <div className="grid gap-3 grid-cols-2 sm:grid-cols-3">
          {M_MODELS.map(m => (
            <button key={m.code} onClick={() => changeModel(m.code)}
              className="flex flex-col items-stretch text-left rounded-xl border border-[#e4e4e0] bg-white p-2 transition-colors hover:border-[#111110]">
              <div className="rounded-lg mb-2 overflow-hidden aspect-[4/5] bg-[#f1efec] flex items-center justify-center">
                {MODEL_PHOTO.has(m.code) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/models/${photoSlug(m.code)}.jpg`} alt={`${m.code} · ${m.name}`} loading="lazy" className="w-full h-full object-cover" />
                ) : (
                  <span className="font-mono text-[22px] text-[#c4c4be]">{m.code}</span>
                )}
              </div>
              <span className="px-1 text-[14px] font-semibold text-[#111110]">{m.name}</span>
              <span className="px-1 pb-1 text-[12px] text-[#9a9a95] leading-snug mt-0.5">{m.desc}</span>
            </button>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className={embed ? 'w-full px-4 py-5' : 'max-w-[1280px] mx-auto px-6 py-6'}>
      {embed && (
        <button onClick={() => setScreen('models')}
          className="mb-4 text-[13px] text-[#4b4b47] hover:text-[#111110]">
          ← Другая модель
        </button>
      )}
      {!embed && (
        <div className="mb-5">
          <h1 className="text-[20px] font-semibold text-[#111110] tracking-tight">Визуализатор 3D</h1>
          <p className="text-[13px] text-[#8a8a85] mt-0.5">Модель → размеры → стекло → цвет. 3D-душевая — вживую.</p>
        </div>
      )}

      {/* Колонка моделей есть только у менеджера: в виджете её место отдано 3D. */}
      <div className={`grid grid-cols-1 gap-5 items-start ${embed ? 'lg:grid-cols-[1fr_360px]' : 'lg:grid-cols-[250px_1fr_330px]'}`}>
        {/* ── Тариф + Модель (сворачивается) ── на мобильном под 3D.
            В виджете колонка не показывается: модель уже выбрана на первом экране. */}
        <div className={`order-2 lg:order-none lg:sticky lg:top-4 space-y-3 ${embed ? 'hidden' : ''}`}>
          <div className="inline-flex w-full rounded-lg border border-[#e4e4e0] overflow-hidden text-[13px] font-medium">
            <button onClick={() => changeTier('budget')}
              className={`flex-1 py-2 ${tier === 'budget' ? 'bg-[#111110] text-white' : 'bg-white text-[#4b4b47]'}`}>Бюджет</button>
            <button onClick={() => changeTier('premium')}
              className={`flex-1 py-2 ${tier === 'premium' ? 'bg-[#111110] text-white' : 'bg-white text-[#4b4b47]'}`}>Премиум</button>
          </div>
          {modelOpen ? (
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-[11px] font-semibold text-[#8a8a85] uppercase tracking-widest">Модель</label>
              </div>
              <div className="grid gap-1.5 max-h-[52vh] overflow-auto pr-1 lg:max-h-none lg:overflow-visible lg:pr-0">
                {M_MODELS.map(m => (
                  <button key={m.code} onClick={() => changeModel(m.code)}
                    className={`text-left px-3 py-2 rounded-lg text-[13px] border transition-colors ${
                      code === m.code ? 'bg-[#111110] text-white border-[#111110]' : 'bg-white text-[#4b4b47] border-[#e4e4e0] hover:border-[#c4c4be]'
                    }`}>
                    <span className="font-mono">{m.code}</span> · {m.name}
                    <span className={`block text-[11px] ${code === m.code ? 'text-white/60' : 'text-[#9a9a95]'}`}>{m.desc}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="bg-white border border-[#e4e4e0] rounded-xl p-4">
              <p className="text-[11px] font-semibold uppercase tracking-widest text-[#8a8a85] mb-1">Модель</p>
              <p className="text-[14px] font-semibold text-[#111110]"><span className="font-mono">{model.code}</span> · {model.name}</p>
              <p className="text-[12px] text-[#9a9a95] mt-0.5">{model.desc}</p>
              <button onClick={() => setModelOpen(true)}
                className="mt-3 w-full text-[13px] font-medium border border-[#e4e4e0] rounded-lg py-2 hover:border-[#111110]">
                Сменить модель
              </button>
            </div>
          )}
        </div>

        {/* ── 3D (всегда виден, на мобильном — первым) ── */}
        <div className="order-1 lg:order-none min-w-0 lg:sticky lg:top-4 space-y-2">
          <div className="flex gap-1 bg-[#f0f0ec] rounded-lg p-1 w-fit mx-auto">
            {([['scheme', 'Монтажная схема'], ['3d', '3D-модель']] as const).map(([v, l]) => (
              <button key={v} onClick={() => setView(v)}
                className={`text-[12px] font-medium rounded-md px-3 py-1 ${view === v ? 'bg-white text-[#111110] shadow-sm' : 'text-[#6b6b66] hover:text-[#111110]'}`}>
                {l}
              </button>
            ))}
          </div>
          {view === 'scheme' && (
            <MountingScheme model={model} dims={dims} thickness={THICKNESS} variant={mVariant} finishHex={finish.hex} finishId={finish.id} choice={hwChoice} />
          )}
          <div ref={sceneRef} className={`bg-[#fafaf9] border border-[#e4e4e0] rounded-xl p-3 ${view === '3d' ? '' : 'hidden'}`}>
            {view === '3d' && <Partition3DView model={model} dims={dims} thickness={THICKNESS}
              finishHex={finish.hex} finishId={finish.id} glassTint={glass.tint} doorOpen={doorOpen} choice={hwChoice} variant={mVariant}
              onCapture={embed ? undefined : holdCapture}
              onPick={embed ? undefined : n => { setPicked(n); setPickedRole(n.role ?? null) }}
              pickedKey={picked?.key ?? null} pickedRole={pickedRole} />}
          </div>
          <div className="flex items-center justify-center gap-3 flex-wrap">
            <p className="text-[12px] text-[#9a9a95]">
              {model.code} · {model.name}{att ? ` · дверь на ${att === 'стена' ? 'стене' : 'стекле'}` : ''}
            </p>
            {att && view === '3d' && (
              <button onClick={() => setDoorOpen(v => !v)}
                className="text-[12px] font-medium border border-[#e4e4e0] rounded-lg px-3 py-1 hover:border-[#111110]">
                {doorOpen ? 'Закрыть дверь' : 'Открыть дверь'}
              </button>
            )}
            {view === '3d' && <button onClick={makePhoto} disabled={photo?.loading}
              className={`text-[12px] font-medium rounded-lg px-3 py-1 border ${
                photo?.loading ? 'border-[#e4e4e0] text-[#9a9a95]' : 'border-[#111110] bg-[#111110] text-white hover:bg-[#2a2a28]'
              }`}>
              {photo?.loading ? 'Создаём вид…' : '✨ Фотореалистичный вид'}
            </button>}
            {!embed && view === '3d' && (
              <button onClick={shootPrintFrame} disabled={shooting}
                className={`text-[12px] font-medium rounded-lg px-3 py-1 border ${
                  shooting ? 'border-[#e4e4e0] text-[#9a9a95]' : 'border-[#e4e4e0] text-[#4b4b47] hover:border-[#111110] hover:text-[#111110]'
                }`}>
                {shooting ? 'Снимаем…' : 'Кадр на печать'}
              </button>
            )}
          </div>
          {photo?.error && <p className="text-center text-[12px] text-[#9a5a2a]">{photo.error}</p>}

          {/* Разметка узла: клик по детали → роль в комплекте, подставленная позиция и
              задан ли вид. Роль считается той же функцией, что и в прайсе (kit.nodeRole),
              поэтому подсветка строки и цена не могут разъехаться. */}
          {!embed && (picked ? (() => {
            const role = picked.role ?? null
            const meta = role && isRole(role) ? ROLE_META[role] : null
            const line = role ? price?.lines.find(l => l.role === role) : undefined
            const variant = role ? kitChoices?.variants.find(v => v.role === role) : undefined
            const chosen = variant?.options.find(o => o.itemId === choice[role!])
              ?? variant?.options.find(o => o.primary) ?? variant?.options[0]
            const position = line?.label ?? chosen?.name ?? null
            const shapeSet = !!picked.shape
            return (
              <div className="bg-white border border-[#e4e4e0] rounded-xl p-3 text-[12px]">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#111110]">{meta?.label ?? (picked.kind === 'metal' ? 'Профиль / штанга' : 'Узел фурнитуры')}</p>
                    <p className="text-[#9a9a95] text-[11px]">{meta?.hint ?? picked.key}</p>
                  </div>
                  <button onClick={() => { setPicked(null); setPickedRole(null) }} className="text-[#9a9a95] hover:text-[#111110] text-[15px] leading-none shrink-0">×</button>
                </div>
                <div className="mt-2 space-y-1">
                  <Row label="Позиция в комплекте" value={position ?? 'не задана'} muted={!position} />
                  {line && <Row label="В комплекте" value={`${line.qty} ${line.unit}`} muted />}
                  <Row label="Вид в 3D" value={shapeSet ? 'задан' : 'угадан по названию'} muted={!shapeSet} />
                </div>
                {!position && (
                  <p className="mt-2 text-[11px] text-[#9a5a2a]">
                    Для этого узла в комплекте модели нет позиции — цена посчитана без него. Добавить: админка «Себестоимость визуализатора».
                  </p>
                )}
                {position && !shapeSet && (
                  <p className="mt-2 text-[11px] text-[#9a5a2a]">
                    Вид не задан — модель угадывает форму по названию позиции. Задать: админка «Себестоимость визуализатора» → эта позиция → поле «вид».
                  </p>
                )}
              </div>
            )
          })() : (
            <p className="text-center text-[11px] text-[#9a9a95]">Кликните по детали в модели — покажу, что это за узел и какая позиция комплекта за ним стоит</p>
          ))}
        </div>

        {/* Телефон: виджет растянут рамкой на всю высоту, прилипающая полоса внутри рамки не
            прилипнет к экрану — поэтому обе цены и заявка первыми, над схемой (она на телефоне
            выше экрана). */}
        {embed && (
          <div className="order-first lg:hidden bg-white border border-[#e4e4e0] rounded-xl p-3">
            {quote?.complete === false ? (
              <p className="text-[13px] text-[#111110]">Цена — по запросу: такую комплектацию посчитает менеджер.</p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <p className="text-[12px] text-[#6b6b66]">Изделие</p>
                  <p className="text-[18px] font-semibold text-[#111110] font-mono leading-tight">{clientFrom != null ? rub(clientFrom) : '…'}</p>
                </div>
                <div>
                  <p className="text-[12px] text-[#6b6b66]">Под ключ</p>
                  <p className="text-[18px] font-semibold text-[#111110] font-mono leading-tight">{turnkeyFrom != null ? rub(turnkeyFrom) : '…'}</p>
                </div>
              </div>
            )}
            {!onSaveVariant && !sent && (
              <button onClick={() => {
                setLeadForm(f => ({ ...f, open: true }))
                requestAnimationFrame(() => leadRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }))
              }} className="mt-2.5 w-full min-h-[44px] bg-[#111110] text-white text-[14px] font-medium rounded-lg">
                Оставить заявку
              </button>
            )}
            <p className="text-[11px] text-[#9a9a95] mt-1.5">Ниже — схема, размеры, стекло и фурнитура; цена пересчитается.</p>
          </div>
        )}

        {/* ── Параметры + спецификация + цена ── на мобильном последним */}
        <div className="order-3 lg:order-none space-y-4">
          <Section title="Габариты">
            <div className="space-y-3.5">
              <Field label="Ширина" value={dims.width} min={c.width[0]} max={c.width[1]} onChange={v => setD('width', v)} />
              {c.needsWidth2 && c.width2 && (
                <Field label={model.shape === 'corner' ? 'Боковая' : 'Ширина 2'} value={dims.width2 ?? 0} min={c.width2[0]} max={c.width2[1]} onChange={v => setD('width2', v)} />
              )}
              <Field label="Высота" value={dims.height} min={c.height[0]} max={c.height[1]} onChange={v => setD('height', v)} />
              {c.doorWidth && (
                <Field label="Дверь" value={dims.doorWidth ?? 600} min={c.doorWidth[0]} max={c.doorWidth[1]} onChange={v => setD('doorWidth', v)} />
              )}
            </div>
          </Section>

          {isM1 && (
            <Section title="Крепление и обвязка">
              <p className="text-[11px] font-semibold text-[#8a8a85] uppercase tracking-widest mb-1.5">Крепление штанги</p>
              <div className="grid grid-cols-2 gap-1.5 mb-3">
                {([
                  ['perp90', 'Перпендикулярно 90°'],
                  ['diag45', 'Под 45° · люкс'],
                  ['stabilizer', 'Стабилизатор'],
                  ['ceiling', 'В потолок'],
                ] as const).map(([m, label]) => (
                  <button key={m} onClick={() => setM1var(v => ({ ...v, mount: m }))}
                    className={`px-2.5 py-2 rounded-lg border text-left text-[12px] leading-tight ${
                      (m1var.mount ?? 'perp90') === m ? 'border-[#111110] bg-[#fafafa] text-[#111110]' : 'border-[#e4e4e0] text-[#4b4b47] hover:border-[#c4c4be]'
                    }`}>{label}</button>
                ))}
              </div>
              <p className="text-[11px] font-semibold text-[#8a8a85] uppercase tracking-widest mb-1.5">Обвязка профилем</p>
              <div className="grid grid-cols-2 gap-1.5">
                {([
                  ['partial', 'Стена + низ'],
                  ['perimeter', 'По периметру'],
                ] as const).map(([p, label]) => (
                  <button key={p} onClick={() => setM1var(v => ({ ...v, profileFrame: p }))}
                    className={`px-2.5 py-2 rounded-lg border text-[12px] ${
                      (m1var.profileFrame ?? 'partial') === p ? 'border-[#111110] bg-[#fafafa] text-[#111110]' : 'border-[#e4e4e0] text-[#4b4b47] hover:border-[#c4c4be]'
                    }`}>{label}</button>
                ))}
              </div>
              {m1var.mount === 'perp90' && (
                <div className="mt-3">
                  <Field label="Глубина поддона" value={dims.trayDepth ?? M1_TRAY_DEPTH_DEFAULT} min={500} max={1500} onChange={v => setD('trayDepth', v)} />
                  {(dims.trayDepth ?? M1_TRAY_DEPTH_DEFAULT) === M1_TRAY_DEPTH_DEFAULT && (
                    <p className="text-[11px] text-[#9a9a95] mt-1">Стандарт {M1_TRAY_DEPTH_DEFAULT} мм — задаёт длину трубы. Можно указать свою; уточняется на замере.</p>
                  )}
                </div>
              )}
              {m1var.mount === 'ceiling' && (
                <div className="mt-3">
                  <Field label="Высота потолка" value={dims.ceilingHeight ?? 2500} min={2200} max={3200} onChange={v => setD('ceilingHeight', v)} />
                  <p className="text-[11px] text-[#9a9a95] mt-1">Стекло тянется до потолка; профиль сверху, по стене и снизу.</p>
                </div>
              )}
            </Section>
          )}

          <Section title="Стекло">
            <div className="grid grid-cols-2 gap-1.5">
              {GLASS_TYPES.map(g => (
                <button key={g.id} onClick={() => setGlassId(g.id)}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-left text-[12px] ${
                    glassId === g.id ? 'border-[#111110] bg-[#fafafa]' : 'border-[#e4e4e0] hover:border-[#c4c4be]'
                  }`}>
                  <span className="w-5 h-5 rounded-full flex-none border border-black/10" style={{ background: g.swatch }} />
                  <span className="text-[#4b4b47] leading-tight">{g.label}</span>
                </button>
              ))}
            </div>
            <p className="text-[11px] text-[#9a9a95] mt-2">Закалённое 8 мм</p>
          </Section>

          <Section title="Цвет фурнитуры">
            <div className="grid grid-cols-5 gap-1.5">
              {finishOptions.map(f => (
                <button key={f.id} onClick={() => setFinishId(f.id)} title={f.label}
                  className={`h-9 rounded-lg border-2 ${finishId === f.id ? 'border-[#111110]' : 'border-[#e4e4e0]'}`}
                  style={{ background: f.hex }} />
              ))}
            </div>
            <p className="text-[12px] text-[#6b6b66] mt-1.5">{finish.label}{tier === 'budget' ? ' · бюджет' : ' · премиум'}</p>
          </Section>

          {/* Выбор позиций по ролям комплекта модели (★ — по умолчанию) */}
          {kitChoices?.variants.map(v => (
            <Section key={v.role} title={v.label}>
              <div className="grid grid-cols-1 gap-1.5">
                {v.options.map(o => (
                  <button key={o.itemId} onClick={() => setChoice(c => ({ ...c, [v.role]: o.itemId }))}
                    className={`px-2.5 py-2 rounded-lg border text-left text-[12px] ${
                      choice[v.role] === o.itemId ? 'border-[#111110] bg-[#fafafa]' : 'border-[#e4e4e0] hover:border-[#c4c4be]'
                    }`}>
                    <span className="text-[#4b4b47] leading-tight">{o.name}{o.primary && !embed ? ' · ★' : ''}</span>
                  </button>
                ))}
              </div>
            </Section>
          ))}
          {/* Выбор количества (например, петли 2 или 3) */}
          {kitChoices?.quantities.map(qn => (
            <Section key={qn.role} title={qn.label}>
              <div className="flex gap-1.5">
                {qn.options.map(n => (
                  <button key={n} onClick={() => setQtyChoice(c => ({ ...c, [qn.role]: n }))}
                    className={`flex-1 px-2.5 py-2 rounded-lg border text-[13px] font-mono ${
                      (qtyChoice[qn.role] ?? qn.def) === n ? 'border-[#111110] bg-[#fafafa] text-[#111110]' : 'border-[#e4e4e0] text-[#4b4b47] hover:border-[#c4c4be]'
                    }`}>{n}</button>
                ))}
              </div>
            </Section>
          ))}

          {!embed && <Section title="Спецификация">
            <Row label="Секции (полотна)" value={`${quantities.sections}`} />
            <Row label="Стекло 8 мм" value={`${quantities.glassM2} м²`} />
            {(quantities.profilePieces.length + quantities.tubePieces.length) > 0 && (
              <Row label="Профиль + штанга" value={`${(totalMeters(quantities.profilePieces) + totalMeters(quantities.tubePieces)).toFixed(2)} м.п.`} />
            )}
            {Object.entries(quantities.hardware).map(([m, qty]) => (
              <Row key={m} label={HARDWARE_LABEL[m] ?? m} value={`${qty} шт`} />
            ))}
          </Section>}

          {/* Подсказки: что конструкции нужно при этих размерах и почему (клиент сам решает о доплате). */}
          {advice.length > 0 && (
            <div className="space-y-2">
              {advice.map(a => (
                <div key={a.kind} className={`rounded-xl border px-4 py-3 ${a.level === 'warn' ? 'bg-[#fdf1ec] border-[#f3cfc0]' : 'bg-[#eef6f3] border-[#cfe6dd]'}`}>
                  <p className="text-[14px] font-semibold text-[#111110]">{a.title}</p>
                  <p className="text-[13px] text-[#4b4b47] mt-0.5">{a.text}</p>
                  {a.action && (
                    <button onClick={() => setHingesPerDoor(a.action!.hingesPerDoor > 2 ? a.action!.hingesPerDoor : null)}
                      className={`mt-2 min-h-[40px] px-3 rounded-lg text-[13px] font-medium ${a.level === 'warn' ? 'bg-[#e8553a] text-white hover:bg-[#d4472e]' : 'border border-[#cfe6dd] bg-white text-[#111110] hover:border-[#111110]'}`}>
                      {a.action.label}{a.delta ? ` · ${a.delta > 0 ? '+' : '−'}${rub(Math.abs(a.delta))}` : ''}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {embed ? (
            <div className="bg-white border border-[#e4e4e0] rounded-xl p-4">
              {quote?.complete === false ? (
                <>
                  <div className="flex items-baseline justify-between">
                    <span className="text-[13px] text-[#6b6b66]">Цена</span>
                    <span className="text-[22px] font-semibold text-[#111110] font-mono">по запросу</span>
                  </div>
                  <p className="text-[11px] text-[#9a9a95] mt-1">Такую комплектацию посчитает менеджер — оставьте телефон.</p>
                </>
              ) : (
                <>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[14px] font-medium text-[#111110]">Изделие</span>
                    <span className="text-[20px] font-semibold text-[#111110] font-mono">{clientFrom != null ? rub(clientFrom) : '…'}</span>
                  </div>
                  <p className="text-[12px] text-[#6b6b66]">Стекло, фурнитура и чертёж — ставите сами по нашей схеме</p>
                  <div className="flex items-baseline justify-between gap-3 mt-3 pt-3 border-t border-[#e4e4e0]">
                    <span className="text-[14px] font-medium text-[#111110]">Под ключ</span>
                    <span className="text-[20px] font-semibold text-[#111110] font-mono">{turnkeyFrom != null ? rub(turnkeyFrom) : '…'}</span>
                  </div>
                  <p className="text-[12px] text-[#6b6b66]">Плюс замер и монтаж — Москва и область</p>
                  <p className="text-[11px] text-[#9a9a95] mt-3">Цена для ваших размеров. Доставка отдельно. Окончательную фиксируем после замера.</p>
                </>
              )}
            </div>
          ) : price ? (
            <div className="bg-white border border-[#e4e4e0] rounded-xl p-4">
              {!price.complete && price.missing.length > 0 && (
                <div className="mb-2 rounded-lg bg-[#fdf3ec] border border-[#f0d9c4] px-3 py-2 text-[12px] text-[#9a5a2a]">
                  ⚠️ Предварительно — не заполнено в комплекте модели: <b>{price.missing.map(m => m.label).join(', ')}</b>
                </div>
              )}
              <Row label="Себестоимость стекла" value={rub(price.glassCost)} muted />
              {/* Строка комплекта ↔ деталь в сцене: наведение подсвечивает узел в 3D. */}
              {price.lines.map(l => (
                <div key={l.role + l.itemId}
                  onMouseEnter={() => !embed && setPickedRole(l.role)}
                  onMouseLeave={() => !embed && setPickedRole(picked?.role ?? null)}
                  className={`-mx-1 px-1 rounded ${!embed ? 'cursor-default hover:bg-[#faf6ee]' : ''} ${pickedRole === l.role ? 'bg-[#fdf3ec]' : ''}`}>
                  <Row label={`${l.label} · ${l.qty} ${l.unit}${l.chosen ? ' · выбор' : ''}`} value={rub(l.total)} muted />
                </div>
              ))}
              {smeta ? (
                <>
                  {smeta.lines.filter(l => l.key !== 'glass' && l.key !== 'hardware').map(l => (
                    <Row key={l.key} label={l.label} value={rub(l.amount)} muted />
                  ))}
                  <Row label="Себестоимость заказа" value={rub(smeta.cost)} />
                  {smeta.missing.length > 0 && (
                    <p className="text-[12px] text-[#9a5a2a] py-1">Нет ставки сметчика: {smeta.missing.join(', ')}</p>
                  )}
                  <div className="flex justify-between items-baseline pt-2 mt-1 border-t border-[#e4e4e0]">
                    <span className="text-[13px] font-semibold text-[#111110]">Цена от ИП, маржа {smeta.targetPct}%</span>
                    <span className="text-[19px] font-semibold text-[#111110] font-mono">{smeta.priceTarget != null ? rub(smeta.priceTarget) : '—'}</span>
                  </div>
                  <Row label={`Минимум, маржа ${smeta.minPct}%`} value={smeta.priceMin != null ? rub(smeta.priceMin) : '—'} />
                  <p className="text-[11px] text-[#9a9a95] pt-1">Материалы — из комплекта модели, работы и цена — сметчик (ставки на {smeta.ratesAsOf}).</p>
                </>
              ) : (
                <p className="text-[12px] text-[#9a9a95] py-1">Сметчик не посчитал цену.</p>
              )}
            </div>
          ) : (
            <div className="bg-white border border-[#e4e4e0] rounded-xl p-4 text-[13px] text-[#9a9a95]">Считаем цену…</div>
          )}

          {onSaveVariant && (
            <div className="space-y-1.5">
              <button disabled={variantSave === 'saving'}
                onClick={async () => {
                  setVariantSave('saving')
                  const ok = await onSaveVariant({
                    model: code, dims, finishId, glassType: glassId, choice, qtyChoice,
                    ...(Object.keys(mVariant).length ? { variant: mVariant } : {}),
                    ...(hingesPerDoor ? { hingesPerDoor } : {}),
                  })
                  setVariantSave(ok ? 'saved' : 'error')
                }}
                className="w-full bg-[#111110] text-white text-[14px] font-medium py-3 rounded-lg hover:bg-[#2a2a28] disabled:opacity-50">
                {variantSave === 'saving' ? 'Сохраняем…' : 'Сохранить мой вариант'}
              </button>
              <p className="text-[12px] text-center text-[#6b6b66]">
                {variantSave === 'saved' ? 'Вариант сохранён, менеджер увидит его и пришлёт уточнённое КП.'
                  : variantSave === 'error' ? 'Не получилось сохранить. Попробуйте ещё раз.'
                  : 'Менеджер получит ваши размеры и цвет и пришлёт уточнённое КП.'}
              </p>
            </div>
          )}

          {embed && !onSaveVariant && (
            <div className="bg-white border border-[#e4e4e0] rounded-xl p-3 space-y-2">
              {project.state === 'saved' && project.key === JSON.stringify({ model: code, dims, finishId, glassType: glassId, choice, qtyChoice, tier, ...(Object.keys(mVariant).length ? { variant: mVariant } : {}), ...(hingesPerDoor ? { hingesPerDoor } : {}) }) ? (
                <>
                  <p className="text-[13px] font-semibold text-[#111110]">Мой 3D-проект сохранён</p>
                  <div className="flex gap-2">
                    <input readOnly value={project.url} onFocus={e => e.currentTarget.select()}
                      className="min-w-0 flex-1 border border-[#e4e4e0] rounded-lg px-2 py-2 text-[12px] text-[#111110]" />
                    <button onClick={async () => {
                      try { await navigator.clipboard.writeText(project.url); setProject({ ...project, copied: true }) } catch { /* выделить вручную */ }
                    }} className="shrink-0 min-h-[40px] px-3 rounded-lg border border-[#e4e4e0] text-[12px] font-medium hover:border-[#111110]">
                      {project.copied ? 'Скопировано' : 'Копировать'}
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <a href={project.url} target="_blank" rel="noopener" className="flex-1 text-center min-h-[40px] leading-[40px] rounded-lg border border-[#e4e4e0] text-[12px] font-medium hover:border-[#111110]">Открыть</a>
                    <a href={`${project.url}/print`} target="_blank" rel="noopener" className="flex-1 text-center min-h-[40px] leading-[40px] rounded-lg border border-[#e4e4e0] text-[12px] font-medium hover:border-[#111110]">Схема в PDF</a>
                  </div>
                </>
              ) : (
                <>
                  <button disabled={project.state === 'saving'} onClick={async () => {
                    setProject({ state: 'saving' })
                    const config = {
                      model: code, dims, finishId, glassType: glassId, choice, qtyChoice, tier,
                      ...(Object.keys(mVariant).length ? { variant: mVariant } : {}),
                      ...(hingesPerDoor ? { hingesPerDoor } : {}),
                    }
                    try {
                      const r = await fetch('/api/configurator/project', {
                        method: 'POST', headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          config,
                          source: typeof document !== 'undefined' ? document.referrer || null : null,
                        }),
                      })
                      const j = await r.json().catch(() => null) as { token?: string } | null
                      if (!r.ok || !j?.token) throw new Error('save')
                      setProject({ state: 'saved', url: `${window.location.origin}/embed/shower/p/${j.token}`, copied: false, key: JSON.stringify(config) })
                    } catch { setProject({ state: 'error' }) }
                  }} className="w-full min-h-[44px] border border-[#111110] text-[#111110] text-[14px] font-medium rounded-lg hover:bg-[#f5f5f3] disabled:opacity-50">
                    {project.state === 'saving' ? 'Сохраняем…' : project.state === 'saved' ? 'Сохранить изменения как новый проект' : 'Сохранить мой 3D-проект'}
                  </button>
                  <p className="text-[11px] text-center text-[#6b6b66]">
                    {project.state === 'error' ? 'Не получилось сохранить. Попробуйте ещё раз.' : 'Ссылка на вашу сборку и схема для монтажа в PDF — без регистрации.'}
                  </p>
                </>
              )}
            </div>
          )}

          {embed && !onSaveVariant && (<div ref={leadRef}>{
            sent ? (
              <div className="bg-[#f0f7f0] border border-[#cfe6cf] rounded-xl p-4 text-center">
                <p className="text-[14px] font-semibold text-[#256029]">Заявка отправлена</p>
                <p className="text-[12px] text-[#4b6b4b] mt-1">Менеджер свяжется с вами.</p>
              </div>
            ) : leadForm.open ? (
              <form onSubmit={e => { e.preventDefault(); void sendLead() }}
                className="bg-white border border-[#e4e4e0] rounded-xl p-4 space-y-2">
                <input value={leadForm.name} onChange={e => setLeadForm(f => ({ ...f, name: e.target.value }))}
                  placeholder="Имя" autoComplete="name" maxLength={120}
                  className="w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[14px] text-[#111110] outline-none focus:border-[#111110]" />
                <input value={leadForm.phone} onChange={e => setLeadForm(f => ({ ...f, phone: e.target.value, error: null }))}
                  placeholder="Телефон" type="tel" autoComplete="tel" inputMode="tel" maxLength={32} required
                  className="w-full border border-[#e4e4e0] rounded-lg px-3 py-2 text-[14px] text-[#111110] outline-none focus:border-[#111110]" />
                <input value={leadForm.website} onChange={e => setLeadForm(f => ({ ...f, website: e.target.value }))}
                  name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
                {leadForm.error && <p className="text-[12px] text-[#c2410c]">{leadForm.error}</p>}
                <button type="submit" disabled={leadForm.sending}
                  className="w-full bg-[#111110] text-white text-[14px] font-medium py-3 rounded-lg hover:bg-[#2a2a28] disabled:opacity-50">
                  {leadForm.sending ? 'Отправляем…' : 'Отправить заявку'}
                </button>
                <p className="text-[11px] text-[#9a9a95] leading-snug">Менеджер перезвонит и уточнит размеры. Нажимая кнопку, вы соглашаетесь на обработку персональных данных.</p>
              </form>
            ) : (
              <button onClick={() => setLeadForm(f => ({ ...f, open: true }))}
                className="w-full bg-[#111110] text-white text-[14px] font-medium py-3 rounded-lg hover:bg-[#2a2a28]">
                Оставить заявку
              </button>
            )
          }</div>)}
        </div>
      </div>

      {/* Фотореалистичный вид — результат */}
      {photo?.image && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={() => setPhoto(null)}>
          <div className="bg-white rounded-2xl max-w-[900px] w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#e4e4e0]">
              <div>
                <p className="text-[14px] font-semibold text-[#111110]">Фотореалистичный вид</p>
                <p className="text-[11px] text-[#9a9a95]">{model.code} · {model.name} · {dims.width}×{dims.height} мм · {glass.label} · {finish.label}</p>
              </div>
              <button onClick={() => setPhoto(null)} className="text-[#9a9a95] hover:text-[#111110] text-[20px] leading-none">×</button>
            </div>
            <div className="overflow-auto p-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- data:URL из генерации, next/image не применим */}
              <img src={photo.image} alt="Фотореалистичный вид душевой" className="w-full h-auto rounded-lg" />
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-[#e4e4e0]">
              <p className="text-[11px] text-[#9a9a95]">Иллюстрация. Точные размеры и комплектация — в расчёте.</p>
              <div className="flex gap-2 shrink-0">
                <button onClick={makePhoto} className="text-[12px] font-medium border border-[#e4e4e0] rounded-lg px-3 py-1.5 hover:border-[#111110]">Ещё вариант</button>
                <a href={photo.image} download={`mglass-${model.code}-${dims.width}x${dims.height}.png`}
                  className="text-[12px] font-medium bg-[#111110] text-white rounded-lg px-3 py-1.5 hover:bg-[#2a2a28]">Скачать</a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
