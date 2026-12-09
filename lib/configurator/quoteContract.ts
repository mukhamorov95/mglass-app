import type { MModel } from '@/lib/configurator/arrangement'
import { buildFromModel, type Assembly, type MDims, type MVariant } from '@/components/configurator/scene/assembly'
import type { RoleId, KitChoices, KitPriceResult } from '@/lib/configurator/kit'
import type { SmetaQuote } from '@/lib/configurator/smetaQuote'
import type { Advice } from '@/lib/configurator/advice'

// Контракт между визуализатором (геометрия, 3D, UI) и прайсом. Клиент присылает выбор,
// сервер отвечает ценой — себестоимость и ставки в браузер не уходят.

export type QuoteRequest = {
  model: string
  dims: MDims
  thickness?: number
  tier?: 'budget' | 'premium'
  glassType?: string
  finishId?: string
  withDelivery?: boolean
  floors?: number
  variant?: MVariant                        // ключи геометрии (mount, profileFrame) — прайс их не трактует
  choice?: Partial<Record<RoleId, string>>  // выбранная позиция в роли
  qtyChoice?: Partial<Record<RoleId, number>> // выбранное количество (петель 2 или 3)
  version?: number                          // версия прайса — считать по снимку, не по живому
  zoneId?: string                           // зона доставки (нет → Москва)
  km?: number                               // километраж за МКАД внутри зоны
  installFactors?: string[]                 // надбавки монтажа: сложная стена, лестница, нестандарт
  hingesPerDoor?: number                    // петель на дверь не меньше (клиент добавил по подсказке)
  orderItems?: number                       // изделий в заказе: делят замер и доставку
  withMeasure?: boolean                     // нет → с замером; false — цена изделия без замера
  withInstall?: boolean                     // нет → с монтажом; false — без монтажа (своими силами по схеме)
}

// Подсказка клиенту + сколько стоит предложенная опция (разница цен при цели маржи).
export type QuoteAdvice = Advice & { delta?: number }

// Провенанс цены: по какой версии прайса и до какой даты действует. Даёт на КП
// «цена действительна до» и воспроизводимость выданного КП.
export type PriceProvenance = { version: number; label: string; publishedAt: string; validUntil: string } | null

export type OptionsResponse = KitChoices          // что предложить клиенту: варианты и количества
// price — себестоимость материалов по комплекту (и старая цена «маржа + налог» для сверки);
// smeta — цена сметчиком от ИП при цели и минимуме маржи. Клиенту уходит smeta.priceTarget.
export type QuoteFull = { full: true; price: KitPriceResult; smeta: SmetaQuote; advice: QuoteAdvice[]; provenance: PriceProvenance }
export type QuotePublic = { full: false; total: number; clientFrom: number; turnkey: number; turnkeyFrom: number; complete: boolean; advice: QuoteAdvice[]; provenance: PriceProvenance }
export type QuoteResponse = QuoteFull | QuotePublic

// Вариант приходит от геометрии и уходит в геометрию — прайс его только передаёт.
// dims несёт trayDepth/ceilingHeight и уходит в геометрию как есть: длину куска трубы
// (глубина поддона) считает она, цену и раскрой — прайс.
export function buildWithVariant(model: MModel, dims: MDims, thickness: number, variant?: MVariant): Assembly {
  return buildFromModel(model, dims, thickness, true, {}, variant ?? {})
}
