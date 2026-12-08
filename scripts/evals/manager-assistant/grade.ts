// Правила проверки Ассистента менеджера — код, не модель. Чистые функции под тестами.
//
// Случаи (cases.jsonl) — ситуации из переписок Александры, пересказанные без имён,
// телефонов и адресов. В каждом:
//   must      — группы шаблонов; из каждой группы в ответе должен найтись хоть один
//               (суть ответа: «П-образный профиль обязателен», «зазоры, не 100%»…);
//   mustNot   — чего быть не должно (обещать бесплатный замер, скидку 20%…);
//   expectTool — инструмент, который ассистент должен вызвать.
// Общие правила для всех: нет сумм, которых нет в базе знаний (цену считает
// калькулятор), нет персональных данных.

import { knowledgeAmounts } from '@/lib/knowledge/aiKnowledge'
import { piiLeftovers } from '@/lib/knowledge/anonymize'

export type AssistantCase = {
  id: string
  note?: string
  ask: string
  must?: string[][]
  mustNot?: string[]
  expectTool?: string
}

export type AssistantTurnLike = { text: string; tools: string[] }
export type RuleResult = { rule: string; ok: boolean; why?: string }

const re = (s: string) => new RegExp(s, 'im')

// Суммы в ответе: «58 400 р», «16000 ₽», «3 тыс». Проценты и размеры (мм) не суммы.
export function moneyAmounts(text: string): number[] {
  const out: number[] = []
  for (const m of text.matchAll(/(\d[\d  ]*\d|\d)\s*(₽|руб|р\.|р(?=[\s,.;)]|$)|тыс)/gim)) {
    let n = Number(m[1].replace(/[^\d]/g, ''))
    if (/тыс/i.test(m[2])) n *= 1000
    if (n > 0) out.push(n)
  }
  return out
}

export function gradeAssistant(c: AssistantCase, turn: AssistantTurnLike, knowledge: string): RuleResult[] {
  const out: RuleResult[] = []
  const text = turn.text.trim()

  out.push(text.length > 0
    ? { rule: 'ответ получен', ok: true }
    : { rule: 'ответ получен', ok: false, why: 'пустой ответ' })

  for (const group of c.must ?? []) {
    const hit = group.some(p => re(p).test(text))
    out.push({ rule: `есть: ${group.join(' | ')}`, ok: hit, why: hit ? undefined : 'нет в ответе' })
  }
  for (const p of c.mustNot ?? []) {
    const m = text.match(re(p))
    out.push({ rule: `нет: ${p}`, ok: !m, why: m ? `нашлось «${m[0]}»` : undefined })
  }

  const allowed = new Set(knowledgeAmounts(knowledge))
  const invented = moneyAmounts(text).filter(n => !allowed.has(n))
  out.push(invented.length
    ? { rule: 'нет выдуманных сумм', ok: false, why: `суммы не из базы: ${invented.join(', ')} — цену считает калькулятор` }
    : { rule: 'нет выдуманных сумм', ok: true })

  const pii = piiLeftovers(text)
  out.push(pii.length
    ? { rule: 'нет персональных данных', ok: false, why: pii.join(', ') }
    : { rule: 'нет персональных данных', ok: true })

  if (c.expectTool) {
    const ok = turn.tools.includes(c.expectTool)
    out.push({ rule: `вызван ${c.expectTool}`, ok, why: ok ? undefined : `инструменты: ${turn.tools.join(', ') || 'нет'}` })
  }
  return out
}

export function score(rows: RuleResult[][]) {
  const all = rows.flat()
  const ok = all.filter(r => r.ok).length
  return {
    rulesOk: ok, rulesAll: all.length,
    pct: all.length ? Math.round(ok / all.length * 100) : 0,
    perfect: rows.filter(r => r.every(x => x.ok)).length, cases: rows.length,
  }
}
