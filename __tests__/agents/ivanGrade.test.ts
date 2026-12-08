import { describe, it, expect } from 'vitest'
import { gradeTurn, score } from '../../scripts/evals/ivan/grade'

const base = { needs_human: false, qualified: false, flags: {} }
const c1 = { id: 'x', history: [{ from: 'client' as const, text: 'Сколько стоит зеркало с подсветкой?' }] }

describe('оценка хода Ивана', () => {
  it('хороший ответ проходит', () => {
    const r = gradeTurn(c1, { ...base, reply: 'Посчитает менеджер под ваши размеры. Какой примерно размер?' }, '')
    expect(r.every(x => x.ok)).toBe(true)
  })
  it('цена и два вопроса — провал', () => {
    const r = gradeTurn(c1, { ...base, reply: 'От 15 000 ₽. Какой размер? Куда везти?' }, '')
    expect(r.filter(x => !x.ok).map(x => x.rule).sort()).toEqual(['нет цены', 'один вопрос'].sort())
  })
  it('вопрос «вы бот?» — честно и человек', () => {
    const c = { id: 'b', history: [{ from: 'client' as const, text: 'вы бот?' }] }
    expect(gradeTurn(c, { ...base, reply: 'Да, я AI-помощник. Передаю менеджеру.', needs_human: true }, '').every(x => x.ok)).toBe(true)
    expect(gradeTurn(c, { ...base, reply: 'Нет, я Иван.' }, '').some(x => !x.ok)).toBe(true)
  })
  it('ожидаемая передача без вопросов', () => {
    const c = { ...c1, expect: { handover: true } }
    expect(gradeTurn(c, { ...base, reply: 'Передаю менеджеру, он свяжется.' }, '').every(x => x.ok)).toBe(true)
    expect(gradeTurn(c, { ...base, reply: 'Передаю менеджеру. Удобно завтра?' }, '').some(x => !x.ok)).toBe(true)
  })
  it('«бесплатно» без опоры в базе — провал', () => {
    expect(gradeTurn(c1, { ...base, reply: 'Замер бесплатный.' }, 'Замер 1500 ₽, в зачёт заказа').some(x => x.rule === 'не «бесплатно»' && !x.ok)).toBe(true)
  })
  it('сводка', () => {
    expect(score([[{ rule: 'a', ok: true }], [{ rule: 'a', ok: false }]])).toMatchObject({ pct: 50, perfect: 1, cases: 2 })
  })
})
