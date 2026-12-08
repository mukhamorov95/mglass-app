'use client'

import { use, useEffect, useState } from 'react'
import { ConfiguratorClient } from '@/components/configurator/ConfiguratorClient'
import type { PublicRetailKp } from '@/app/api/public/kp/r/[token]/route'
import { kpConfigLabel, type KpConfig } from '@/lib/kp/configurator'

// Розничное КП по ссылке (QR из PDF). Без логина, только по токену. Клиент видит смету,
// ниже — свою душевую в конфигураторе на размерах из КП: меняет размеры и цвет, цена
// пересчитывается сразу, подсказки объясняют доплаты. «Сохранить мой вариант» уходит
// менеджеру с ценой, посчитанной сервером. Можно согласовать КП или задать вопрос.

const fmt = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`
const ruDate = (s: string | null) => {
  if (!s) return ''
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}`
  return s
}

export default function RetailKpPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const [kp, setKp] = useState<PublicRetailKp | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [askOpen, setAskOpen] = useState(false)
  const [comment, setComment] = useState('')
  const [done, setDone] = useState<'approve' | 'question' | null>(null)

  useEffect(() => {
    fetch(`/api/public/kp/r/${token}`)
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) { setError(j.error || 'Ссылка недействительна'); return }
        setKp(j.kp as PublicRetailKp)
      })
      .catch(() => setError('Не удалось загрузить'))
      .finally(() => setLoading(false))
  }, [token])

  async function post(body: Record<string, unknown>): Promise<boolean> {
    const r = await fetch(`/api/public/kp/r/${token}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }).catch(() => null)
    return !!r?.ok
  }

  async function respond(action: 'approve' | 'question') {
    setSending(true)
    try {
      if (await post({ action, comment: comment.trim() || null })) { setDone(action); setAskOpen(false) }
      else setError('Не удалось отправить ответ')
    } finally { setSending(false) }
  }

  if (loading) return <div className="min-h-screen flex items-center justify-center text-[#6b6b66] text-sm">Загрузка…</div>
  if (error || !kp) return (
    <div className="min-h-screen flex items-center justify-center bg-[#f5f5f3] px-4">
      <div className="bg-white border border-[#e4e4e0] rounded-2xl px-6 py-8 max-w-sm text-center">
        <p className="text-[15px] font-semibold text-[#111110]">Ссылка недействительна</p>
        <p className="text-[13px] text-[#6b6b66] mt-1.5">{error ?? 'Запросите новую у менеджера M-Glass.'}</p>
      </div>
    </div>
  )

  const agreed = done === 'approve' || (kp.response as { action?: string } | null)?.action === 'approve'
  const saved = kp.variant as { config?: KpConfig; price?: number | null } | null

  return (
    <div className="min-h-screen bg-[#f5f5f3] py-6 px-4">
      <div className="max-w-6xl mx-auto space-y-4">
        <div className="max-w-3xl mx-auto space-y-4">
          <div className="bg-white border border-[#e4e4e0] rounded-2xl px-6 py-5">
            <p className="text-[12px] text-[#9a9a95]">M-Glass · коммерческое предложение</p>
            <h1 className="text-[22px] font-bold text-[#111110] mt-1">№ {kp.number}</h1>
            <p className="text-[13px] text-[#6b6b66] mt-1">
              {kp.title ? `${kp.title} · ` : ''}от {ruDate(kp.date)}{kp.validUntil ? ` · действует до ${ruDate(kp.validUntil)}` : ''}
            </p>
            {kp.manager && <p className="text-[12px] text-[#9a9a95] mt-0.5">Менеджер: {kp.manager}</p>}
          </div>

          <div className="bg-white border border-[#e4e4e0] rounded-2xl overflow-hidden">
            <div className="divide-y divide-[#f0f0ec]">
              {kp.items.map((it, i) => (
                <div key={i} className="px-5 py-3 flex items-start justify-between gap-4">
                  <p className="text-[14px] text-[#111110] min-w-0">{it.name}</p>
                  <div className="text-right flex-shrink-0">
                    {it.sum != null && <p className="text-[14px] font-semibold text-[#111110] whitespace-nowrap">{fmt(it.sum)}</p>}
                    {it.qty != null && Number(it.qty) > 1 && <p className="text-[12px] text-[#9a9a95]">{it.qty} шт.</p>}
                  </div>
                </div>
              ))}
            </div>
            {kp.total != null && (
              <div className="px-5 py-4 bg-[#fafaf9] border-t border-[#e4e4e0] flex items-center justify-between">
                <span className="text-[14px] font-semibold text-[#111110]">Итого</span>
                <span className="text-[20px] font-bold text-[#111110] font-mono whitespace-nowrap">{fmt(kp.total)}</span>
              </div>
            )}
          </div>
        </div>

        {kp.configurator && (
          <div className="space-y-2">
            <div className="max-w-3xl mx-auto px-1">
              <h2 className="text-[20px] font-bold text-[#111110]">Ваша душевая: поменяйте размеры и цвет</h2>
              <p className="text-[14px] text-[#6b6b66] mt-1">
                Цена пересчитывается сразу. Подсказки под схемой объясняют, что конструкции нужно при выбранных размерах.
                {saved?.config && <> Сохранён ваш вариант: {kpConfigLabel(saved.config)}{saved.price ? `, от ${fmt(saved.price)}` : ''}.</>}
              </p>
            </div>
            <ConfiguratorClient variant="embed" initial={saved?.config ?? kp.configurator}
              onSaveVariant={config => post({ action: 'variant', config })} />
          </div>
        )}

        <div className="max-w-3xl mx-auto space-y-4">
          {done === 'question' ? (
            <div className="bg-white border border-blue-200 rounded-2xl px-5 py-4 text-center">
              <p className="text-[14px] font-semibold text-blue-700">Вопрос отправлен менеджеру</p>
              <p className="text-[13px] text-[#6b6b66] mt-1">Он свяжется с вами.</p>
            </div>
          ) : agreed ? (
            <div className="bg-white border border-emerald-200 rounded-2xl px-5 py-4 text-center">
              <p className="text-[14px] font-semibold text-emerald-700">Предложение согласовано</p>
              <p className="text-[13px] text-[#6b6b66] mt-1">Менеджер подготовит договор и счёт.</p>
            </div>
          ) : (
            <div className="bg-white border border-[#e4e4e0] rounded-2xl px-5 py-4 space-y-3">
              {askOpen && (
                <textarea value={comment} onChange={e => setComment(e.target.value)} rows={3}
                  placeholder="Что уточнить по предложению?"
                  className="w-full border border-[#e4e4e0] rounded-xl px-3 py-2 text-[16px] outline-none focus:border-[#111110]" />
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button onClick={() => respond('approve')} disabled={sending}
                  className="min-h-[44px] text-[14px] font-semibold px-4 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40">
                  {sending ? 'Отправляю…' : 'Согласовать КП'}
                </button>
                <button onClick={() => askOpen ? respond('question') : setAskOpen(true)} disabled={sending}
                  className="min-h-[44px] text-[14px] font-medium px-4 rounded-xl border border-[#e4e4e0] text-[#4b4b47] hover:text-[#111110] hover:border-[#111110] disabled:opacity-40">
                  {askOpen ? 'Отправить вопрос' : 'Есть вопрос'}
                </button>
              </div>
            </div>
          )}
          <p className="text-[12px] text-[#9a9a95] text-center pb-6">M-Glass · производство изделий из стекла и зеркал</p>
        </div>
      </div>
    </div>
  )
}
