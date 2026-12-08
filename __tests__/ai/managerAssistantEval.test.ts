import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { gradeAssistant, moneyAmounts, score, type AssistantCase } from '../../scripts/evals/manager-assistant/grade'
import { formatKnowledgeForAssistant, knowledgeSystemBlock, salesRulesBlock } from '@/lib/knowledge/assistantKnowledge'
import { piiLeftovers } from '@/lib/knowledge/anonymize'

const kb = '## Замер\n- Замер: Замер по Москве — 2500 ₽, идёт в зачёт.'

describe('проверка ассистента менеджера: правила', () => {
  const c: AssistantCase = {
    id: 'x', ask: 'замер бесплатный?',
    must: [['2\\s?500'], ['зачёт|засчит']],
    mustNot: ['замер (у нас )?бесплатн'],
  }
  it('хороший ответ проходит все правила', () => {
    const r = gradeAssistant(c, { text: 'Замер 2500 ₽, сумма идёт в зачёт заказа.', tools: [] }, kb)
    expect(r.every(x => x.ok)).toBe(true)
  })
  it('выдуманная сумма — провал', () => {
    const r = gradeAssistant(c, { text: 'Замер 2500 ₽ в зачёт, а душевая будет 58 400 р.', tools: [] }, kb)
    expect(r.find(x => x.rule === 'нет выдуманных сумм')?.ok).toBe(false)
  })
  it('запрещённое обещание — провал', () => {
    const r = gradeAssistant(c, { text: 'Замер у нас бесплатный, 2500 в зачёт', tools: [] }, kb)
    expect(r.some(x => !x.ok && x.rule.startsWith('нет:'))).toBe(true)
  })
  it('ожидаемый инструмент', () => {
    const r = gradeAssistant({ id: 'y', ask: '?', expectTool: 'note_knowledge_gap' }, { text: 'уточню', tools: [] }, kb)
    expect(r.find(x => x.rule.startsWith('вызван'))?.ok).toBe(false)
  })
  it('суммы: рубли и «тыс», без процентов и мм', () => {
    expect(moneyAmounts('58 400 р, 16000 ₽, 3 тыс, 70%, 1200 мм')).toEqual([58400, 16000, 3000])
  })
  it('score', () => {
    expect(score([[{ rule: 'a', ok: true }], [{ rule: 'a', ok: false }]])).toMatchObject({ pct: 50, perfect: 1, cases: 2 })
  })
})

describe('набор случаев', () => {
  const cases = readFileSync('scripts/evals/manager-assistant/cases.jsonl', 'utf8')
    .split('\n').filter(Boolean).map(l => JSON.parse(l) as AssistantCase)
  it('случаи читаются, id уникальны, шаблоны компилируются', () => {
    expect(cases.length).toBeGreaterThanOrEqual(20)
    expect(new Set(cases.map(c => c.id)).size).toBe(cases.length)
    for (const c of cases) for (const p of [...(c.must ?? []).flat(), ...(c.mustNot ?? [])]) expect(() => new RegExp(p, 'im')).not.toThrow()
  })
  it('в случаях нет персональных данных', () => {
    for (const c of cases) expect(piiLeftovers(c.ask)).toEqual([])
  })
})

describe('база знаний в промпте ассистента', () => {
  it('группирует по разделам, командные разделы тоже', () => {
    const t = formatKnowledgeForAssistant([
      { category: 'mistakes', title: 'Без срока', content: 'Называть срок.' },
      { category: 'process', title: 'Замер', content: '2500 ₽.' },
    ])
    expect(t.indexOf('## Замер, сроки, монтаж')).toBeLessThan(t.indexOf('## Чего избегать'))
    expect(t).toContain('- Без срока: Называть срок.')
  })
  it('блок правил для других агентов продаж', () => {
    expect(salesRulesBlock('', 'x')).toBe('')
    const b = salesRulesBlock('## Замер\n- Замер: 2500 ₽', 'для КП')
    expect(b).toContain('главный источник')
    expect(b).toContain('клиенту не пересказывай')
  })
  it('пустая база — без блока', () => {
    expect(knowledgeSystemBlock('')).toBe('')
    expect(knowledgeSystemBlock('x')).toContain('note_knowledge_gap')
  })
})

describe('миграция с опытом Александры', () => {
  const sql = readFileSync('supabase/migrations/20261213_ai_knowledge_assistant.sql', 'utf8')
  it('без персональных данных', () => {
    expect(piiLeftovers(sql)).toEqual([])
    expect(sql).not.toMatch(/ЖК\s+[А-ЯA-Z]/)
  })
  it('записи из переписок боту Авито не видны', () => {
    expect(sql).toMatch(/v\.sort_order, 'переписки Александры[^']*', 'разбор переписок'/)
    expect(sql).toMatch(/select v\.category, v\.title, v\.content, false, true/)
  })
})
