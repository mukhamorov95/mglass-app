// Детерминированный скоринг заявки Авито по флажкам.
// ВАЖНО: решение «отдать человеку» принимает эта функция (код), а не модель —
// прозрачно, воспроизводимо, тестируемо. Модельный score остаётся как «мнение».

import {
  POSITIVE_FLAGS, CORE_KEYS, DISQUALIFY_KEYS, ASK_ORDER,
  type FlagKey, type LeadFlags,
} from './flags'
import { SPEC_KEYS } from '@/lib/b2b/specQuestions'

export type Heat = 'cold' | 'warm' | 'hot'

export type LeadScore = {
  readiness: number          // 0..100 — доля собранного «веса» положительных флагов
  heat: Heat                 // cold → бот молчит | warm → бот добирает | hot → человеку
  isHot: boolean             // сработало правило «горячий, следим»
  measureClosed: boolean     // готов на замер — передача менеджеру, он подтверждает время
  disqualified: boolean      // есть дисквалифицирующий флаг
  coreDone: number           // сколько ядровых флагов собрано
  coreTotal: number
  missingNext: FlagKey | null // какой флаг боту добывать следующим (по ASK_ORDER)
  reason: string             // человекочитаемое объяснение светофора
}

const TOTAL_POSITIVE_WEIGHT = POSITIVE_FLAGS.reduce((s, f) => s + f.weight, 0)

// Флаг считается собранным с учётом старых карточек: до 17.09 готовность объекта
// писалась в object_ready, отдельного finish_known не было.
function has(flags: LeadFlags, k: FlagKey): boolean {
  if (k === 'finish_known') return !!flags.finish_known || !!flags.object_ready
  return !!flags[k]
}

/**
 * Когда клиент уходит менеджеру. 17.09.2026: собран портрет — сразу менеджеру.
 * 07.12.2026 (профиль продажника): всю подготовку делает Иван, поэтому:
 * — собран портрет: изделие, размеры, сверены стекло и фурнитура, известно про
 *   чистовую, адрес, телефон;
 * — клиент спросил цену, и известны изделие, размеры и адрес: цену «под ключ» без
 *   адреса не посчитать, а с ним менеджер сразу считает. Адрес Иван просит именно так:
 *   «чтобы посчитать под ключ»;
 * — клиент сам готов на замер и дал телефон. Время замера подтверждает менеджер.
 */
export function scoreLead(flags: LeadFlags): LeadScore {
  const disqualified = DISQUALIFY_KEYS.some(k => flags[k])
  // Иван B2B ведёт другой портрет: параметры заказа по порядку владельца, а не
  // чистовую с адресом (lib/b2b/specQuestions.ts).
  const b2b = !!flags.b2b
  const keys: readonly FlagKey[] = b2b ? SPEC_KEYS : CORE_KEYS
  const order: readonly FlagKey[] = b2b ? SPEC_KEYS : ASK_ORDER
  const coreTotal = keys.length
  const coreDone = keys.filter(k => has(flags, k)).length

  const setWeight = POSITIVE_FLAGS.filter(f => has(flags, f.key)).reduce((s, f) => s + f.weight, 0)
  const readiness = disqualified || TOTAL_POSITIVE_WEIGHT === 0
    ? 0
    : Math.min(100, Math.round((100 * setWeight) / TOTAL_POSITIVE_WEIGHT))

  const portrait = coreDone === coreTotal
  const priceTrack = !b2b && !!flags.price_asked && !!flags.product && !!flags.sizes && !!flags.address_known
  const measureTrack = !!flags.ready_measure && !!flags.contact
  const isHot = !disqualified && (portrait || priceTrack || measureTrack)

  // Клиент согласен на замер, и замерять можно: адрес есть, чистовые поверхности готовы.
  // Назначает и подтверждает замер менеджер — Иван только передаёт.
  const measureClosed = !disqualified && !!flags.measure_agreed && !!flags.contact
    && !!flags.address_known && !!flags.object_ready

  let heat: Heat = 'cold'
  if (!disqualified) {
    if (isHot) heat = 'hot'
    else if (readiness > 0) heat = 'warm'
  }

  const missingNext = disqualified || isHot ? null : (order.find(k => !has(flags, k)) ?? null)

  const reason = disqualified
    ? 'дисквалификация (не наш профиль / отказ / спам)'
    : portrait ? (b2b ? 'по заказу всё ясно — считает менеджер' : 'собран портрет клиента')
      : priceTrack ? 'спросил цену, адрес есть — считает менеджер'
        : measureTrack ? 'готов на замер + телефон'
          : heat === 'warm' || coreDone > 0 ? `${b2b ? 'заказ' : 'портрет'} ${coreDone}/${coreTotal}` : 'новый лид'

  return { readiness, heat, isHot, measureClosed, disqualified, coreDone, coreTotal, missingNext, reason }
}
