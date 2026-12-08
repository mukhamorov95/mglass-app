import { describe, it, expect } from 'vitest'
import { readSpecFromText, nextSpecQuestion, specComplete } from '@/lib/b2b/specQuestions'

describe('Иван B2B: разбор заказа', () => {
  it('стекло без подробностей — первый вопрос про толщину, материал не засчитан', () => {
    const r = readSpecFromText('Нужно стекло 600х400, 3 штуки')
    expect(r.kind).toBe('glass')
    expect(r.flags.spec_kind).toBe(true)
    expect(r.flags.spec_material).toBeUndefined()
    expect(nextSpecQuestion({ b2b: true, ...r.flags })?.key).toBe('spec_thickness')
  })

  it('зеркало: материал и закалку не спрашиваем', () => {
    const r = readSpecFromText('Зеркало 4 мм 800х600 с полировкой')
    expect(r.kind).toBe('mirror')
    expect(r.flags.spec_material).toBe(true)
    expect(r.flags.spec_tempering).toBe(true)
    expect(r.flags.spec_edge).toBe(true)
    expect(nextSpecQuestion({ b2b: true, ...r.flags })?.key).toBe('spec_holes')
  })

  it('на Авито про закалку не пишут — её спросим после кромки', () => {
    const r = readSpecFromText('Осветлённое стекло 8 мм, 1200х500, шлифовка кромки')
    expect(r.flags.spec_material).toBe(true)
    expect(r.flags.spec_edge).toBe(true)
    expect(nextSpecQuestion({ b2b: true, ...r.flags })?.key).toBe('spec_tempering')
  })

  it('«без закалки» и «без отверстий» — ответы, а не пробелы', () => {
    const r = readSpecFromText('стекло прозрачное 6 мм без закалки, без отверстий, 500х500, полировка')
    expect(r.flags.spec_tempering).toBe(true)
    expect(r.flags.spec_holes).toBe(true)
    expect(r.known).toContain('без закалки')
  })

  it('фацет не упомянут — про фацет не спрашиваем', () => {
    expect(readSpecFromText('зеркало 4 мм, 3 штуки 500х500').flags.spec_facet).toBe(true)
  })

  it('фацет на нескольких деталях — уточняем, на каких', () => {
    const r = readSpecFromText('зеркало с фацетом, 3 штуки 500х500')
    expect(r.flags.spec_facet).toBeUndefined()
  })

  it('фацет «на всех» — ясно', () => {
    expect(readSpecFromText('3 зеркала 500х500, фацет на всех').flags.spec_facet).toBe(true)
  })

  it('скругления видны в тексте — криволинейку не спрашиваем', () => {
    expect(readSpecFromText('стекло 10 мм со скруглёнными углами').flags.spec_curves).toBe(true)
  })

  it('всё ясно — вопросов нет', () => {
    const flags = {
      b2b: true, spec_kind: true, spec_thickness: true, spec_material: true, spec_edge: true,
      spec_tempering: true, spec_holes: true, spec_curves: true, spec_facet: true,
    }
    expect(nextSpecQuestion(flags)).toBeNull()
    expect(specComplete(flags)).toBe(true)
  })
})
