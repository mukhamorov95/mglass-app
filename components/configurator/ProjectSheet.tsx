'use client'

import { MountingScheme } from '@/components/configurator/MountingScheme'
import { getModel } from '@/lib/configurator/arrangement'
import { FINISHES } from '@/lib/configurator/catalog'
import type { KpConfig } from '@/lib/kp/configurator'

const GLASS_LABEL: Record<string, string> = {
  clear: 'Прозрачное', crystal: 'Осветлённое Crystal Vision', bronze: 'Тонированное бронза', graphite: 'Тонированное графит',
}
const rub = (n: number) => `${n.toLocaleString('ru-RU')} ₽`

export function ProjectSheet({ config, priceProduct, priceTurnkey, createdAt }: {
  config: KpConfig; priceProduct: number | null; priceTurnkey: number | null; createdAt: string
}) {
  const model = getModel(config.model)
  const finish = FINISHES.find(f => f.id === config.finishId) ?? FINISHES[0]
  const d = config.dims
  const size = [d.width, d.width2, d.height].filter(Boolean).join(' × ')
  return (
    <div className="max-w-[820px] mx-auto p-6 print:p-0 text-[#111110] bg-white">
      <style>{'@page { size: A4; margin: 12mm } @media print { .no-print { display: none !important } }'}</style>
      <div className="no-print mb-4 flex justify-end">
        <button onClick={() => window.print()} className="min-h-[40px] px-4 rounded-lg bg-[#111110] text-white text-[14px] font-medium">
          Сохранить в PDF / печать
        </button>
      </div>
      <div className="flex items-start justify-between border-b border-[#e4e4e0] pb-3 mb-4">
        <div>
          <p className="text-[20px] font-semibold">Мой 3D-проект душевой</p>
          <p className="text-[13px] text-[#6b6b66]">{model.code} · {model.name} · {size} мм</p>
        </div>
        <div className="text-right text-[12px] text-[#6b6b66]">
          <p className="font-semibold text-[#111110]">M-Glass</p>
          <p>{new Date(createdAt).toLocaleDateString('ru-RU')}</p>
        </div>
      </div>
      <MountingScheme model={model} dims={d} thickness={8} variant={config.variant} finishHex={finish.hex} finishId={finish.id} />
      <div className="grid grid-cols-2 gap-4 mt-4 text-[13px] break-inside-avoid">
        <div className="space-y-1">
          <p><span className="text-[#6b6b66]">Стекло:</span> {GLASS_LABEL[config.glassType ?? 'clear'] ?? 'Прозрачное'}, закалённое 8 мм</p>
          <p><span className="text-[#6b6b66]">Фурнитура:</span> {finish.label}, {config.tier === 'premium' ? 'премиум' : 'бюджет'}</p>
          {d.doorWidth ? <p><span className="text-[#6b6b66]">Дверь:</span> {d.doorWidth} мм</p> : null}
        </div>
        <div className="space-y-1">
          <p className="flex justify-between"><span>Изделие</span><b className="font-mono">{priceProduct != null ? rub(priceProduct) : 'по запросу'}</b></p>
          <p className="text-[11px] text-[#6b6b66]">Стекло, фурнитура и чертёж — ставите сами по схеме</p>
          <p className="flex justify-between pt-1"><span>Под ключ</span><b className="font-mono">{priceTurnkey != null ? rub(priceTurnkey) : 'по запросу'}</b></p>
          <p className="text-[11px] text-[#6b6b66]">Плюс замер и монтаж — Москва и область</p>
        </div>
      </div>
      <p className="text-[11px] text-[#9a9a95] mt-4">Цена на дату проекта, доставка отдельно. Окончательную фиксируем после замера. Схема — для согласования, размеры для производства снимает замерщик.</p>
    </div>
  )
}
