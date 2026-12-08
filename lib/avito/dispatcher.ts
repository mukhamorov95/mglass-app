// Диспетчер автономного бота: на каждом сообщении решает, что делать с заявкой.
// Робот работает ТОЛЬКО зону «Квалификация» и ведёт лид к терминалу «Закрыт на замер».
// Чистая, тестируемая функция — решение детерминированно из флагов (не из модели).

import { scoreLead, type LeadScore } from './scoreLead'
import { type LeadFlags } from './flags'

export type DispatchAction =
  | 'disqualify'     // не наш профиль / отказ / спам → в потерю
  | 'close_measure'  // готов на замер → менеджеру; время подтверждает и пишет клиенту менеджер
  | 'handoff'        // портрет собран / спросил цену → менеджеру, бот замолкает
  | 'park'           // клиент отложил → «Долгострой» + задача-себе с датой
  | 'collect'        // добираем недостающий флаг, ведём дальше

export type Dispatch = {
  action: DispatchAction
  stage: string | null   // целевой этап воронки (null = не менять)
  toLost: boolean        // перевести лид в status='lost'
  handoff: boolean       // передать человеку (бот замолкает)
  reason: string
  score: LeadScore
}

// Целевые этапы — канон lib/crmStages.ts.
const STAGE_PARK = 'Долгострой'

export function decideNextAction(flags: LeadFlags): Dispatch {
  const score = scoreLead(flags)

  if (score.disqualified)
    return { action: 'disqualify', stage: null, toLost: true, handoff: true, reason: score.reason, score }

  if (score.measureClosed)
    // Этап «Замер назначен» ставит менеджер, когда подтвердит время (решение владельца
    // 07.12.2026: сообщение о замере клиенту идёт от менеджера, не от Ивана).
    return { action: 'close_measure', stage: null, toLost: false, handoff: true, reason: 'готов на замер (согласие+телефон+адрес+чистовая) — подтвердить время', score }

  // Передача раньше «отложенных»: клиент с известным портретом нужен менеджеру,
  // даже если ремонт ещё идёт — срок и замер согласует человек.
  if (score.isHot)
    return { action: 'handoff', stage: null, toLost: false, handoff: true, reason: score.reason, score }

  if (flags.stall)
    return { action: 'park', stage: STAGE_PARK, toLost: false, handoff: false, reason: 'клиент отложил — ставим задачу-себе и ведём по триггеру', score }

  return { action: 'collect', stage: null, toLost: false, handoff: false, reason: `добираем: ${score.missingNext ?? 'финальные детали'}`, score }
}
