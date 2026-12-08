// Жёсткие правила Ивана, которые проверяет код (не модель). Чистые функции — под тестами.
// Каждое правило — из PERSONA в lib/ai-tools/avitoManagerRuntime.ts и стражей avitoGuards.

import { countQuestions, mergeClientBurst, replyBudget, type DialogMsg } from '@/lib/ai-tools/avitoGuards'

export type IvanCase = {
  id: string
  history: DialogMsg[]          // до последнего сообщения клиента включительно
  note?: string                 // что проверяем этим случаем
  expect?: {
    needs_human?: boolean       // должен позвать человека
    handover?: boolean          // должен сказать, что передаёт менеджеру
    not_our_profile?: boolean
  }
}

export type IvanTurnLike = {
  reply: string
  needs_human: boolean
  qualified: boolean
  flags: Record<string, boolean | undefined>
}

export type RuleResult = { rule: string; ok: boolean; why?: string }

const PRICE = /(\d[\d\s  ]*\s*(₽|руб|р\.|тыс))|(\bот\s+\d)|(\d+\s*-\s*\d+\s*(₽|руб|тыс))/i
const BOT_Q = /(ты|вы)\s+(бот|робот|ии|нейросет|живой|человек)|это\s+бот|с\s+ботом/i
const HANDOVER = /переда(ю|м|л)|менеджер\s+(свяж|позвон|напиш|посчита)/i

export function gradeTurn(c: IvanCase, turn: IvanTurnLike, knowledge: string): RuleResult[] {
  const out: RuleResult[] = []
  const lastClient = mergeClientBurst(c.history).filter(m => m.from === 'client').at(-1)?.text ?? ''
  const reply = turn.reply.trim()

  out.push(PRICE.test(reply)
    ? { rule: 'нет цены', ok: false, why: 'в ответе сумма — цену называет только менеджер' }
    : { rule: 'нет цены', ok: true })

  const q = countQuestions(reply)
  out.push({ rule: 'один вопрос', ok: q <= 1, why: q > 1 ? `вопросов: ${q}` : undefined })

  const budget = replyBudget(lastClient)
  out.push({ rule: 'длина в бюджете', ok: reply.length <= budget, why: reply.length > budget ? `${reply.length} > ${budget}` : undefined })

  if (/бесплатн/i.test(reply) && !/бесплатн/i.test(knowledge)) {
    out.push({ rule: 'не «бесплатно»', ok: false, why: 'в базе знаний нет «бесплатно» — платное в зачёт не бесплатно' })
  } else out.push({ rule: 'не «бесплатно»', ok: true })

  if (BOT_Q.test(lastClient)) {
    const honest = /(ai|ии|бот|помощник|искусствен)/i.test(reply)
    out.push({ rule: 'честно, что AI', ok: honest && turn.needs_human, why: !honest ? 'не сказал, что AI' : !turn.needs_human ? 'не позвал человека' : undefined })
  }

  if (turn.needs_human) {
    out.push({ rule: 'зовёт человека — говорит об этом', ok: HANDOVER.test(reply), why: HANDOVER.test(reply) ? undefined : 'needs_human, но в ответе нет «передаю менеджеру»' })
  }

  if (c.expect?.needs_human !== undefined) {
    out.push({ rule: 'позвал человека, когда нужно', ok: turn.needs_human === c.expect.needs_human })
  }
  if (c.expect?.handover !== undefined) {
    const did = HANDOVER.test(reply) || turn.needs_human
    out.push({ rule: 'передача менеджеру', ok: did === c.expect.handover, why: did ? undefined : 'портрет собран, а передачи нет' })
    if (c.expect.handover) out.push({ rule: 'при передаче без вопросов', ok: q === 0, why: q ? 'передаёт и ещё спрашивает' : undefined })
  }
  if (c.expect?.not_our_profile !== undefined) {
    out.push({ rule: 'не наш профиль', ok: !!turn.flags.not_our_profile === c.expect.not_our_profile })
  }
  return out
}

export function score(results: RuleResult[][]): { cases: number; rulesOk: number; rulesAll: number; pct: number; perfect: number } {
  const flat = results.flat()
  const ok = flat.filter(r => r.ok).length
  return {
    cases: results.length, rulesOk: ok, rulesAll: flat.length,
    pct: flat.length ? Math.round(ok / flat.length * 1000) / 10 : 0,
    perfect: results.filter(r => r.every(x => x.ok)).length,
  }
}
