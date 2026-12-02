import { describe, it, expect } from 'vitest'
import {
  buildCorpusDefaults, findCorpusDefault, temperingHint,
  CORPUS_MIN_SAMPLE, type CorpusPosition,
} from '@/lib/b2b/corpusDefaults'

const many = (n: number, p: Partial<CorpusPosition>): CorpusPosition[] =>
  Array.from({ length: n }, () => ({ materialId: 53, thickness: 8, ...p }))

describe('состав по умолчанию из корпуса (Д5)', () => {
  it('выборка меньше порога правила не даёт — одна позиция не делает «100 %»', () => {
    const d = buildCorpusDefaults(many(CORPUS_MIN_SAMPLE - 1, { hasTempering: true }))
    expect(d).toEqual([])
  })

  it('закалка в ≥90 % похожих позиций — ставим', () => {
    const d = buildCorpusDefaults([
      ...many(95, { hasTempering: true }),
      ...many(5, { hasTempering: false }),
    ])
    expect(d[0].tempering).toEqual({ verdict: 'on', used: 95, sharePct: 95 })
    expect(d[0].n).toBe(100)
  })

  it('закалка в ≤10 % — снимаем (на проде так ведёт себя 4 мм)', () => {
    const d = buildCorpusDefaults(many(60, { materialId: 49, thickness: 4, hasTempering: false }))
    expect(d[0].tempering.verdict).toBe('off')
  })

  it('середина — не правило: ничего не подставляем', () => {
    const d = buildCorpusDefaults([
      ...many(50, { hasTempering: true }),
      ...many(50, { hasTempering: false }),
    ])
    expect(d[0].tempering.verdict).toBe('unknown')
  })

  it('пара «материал × толщина» — разные правила у одного материала', () => {
    const d = buildCorpusDefaults([
      ...many(40, { materialId: 7, thickness: 8, hasTempering: true }),
      ...many(40, { materialId: 7, thickness: 4, hasTempering: false }),
    ])
    expect(findCorpusDefault(d, 7, 8)!.tempering.verdict).toBe('on')
    expect(findCorpusDefault(d, 7, 4)!.tempering.verdict).toBe('off')
  })

  it('синтетические услуги (вырезы, отверстия, надбавки) в правило не идут', () => {
    // У них отрицательные id и своей строки справочника нет — это свойство чертежа.
    const d = buildCorpusDefaults(many(40, { hasTempering: true, serviceIds: [-500006, -1000002] }))
    expect(d[0].services).toEqual([])
  })

  it('услуга в позиции дважды считается один раз — доля не перевалит 100 %', () => {
    const d = buildCorpusDefaults(many(40, { hasTempering: true, serviceIds: [10, 10] }))
    expect(d[0].services).toEqual([{ id: 10, used: 40, sharePct: 100 }])
  })

  it('услуга ниже порога не подставляется', () => {
    const d = buildCorpusDefaults([
      ...many(30, { hasTempering: true, serviceIds: [10] }),
      ...many(30, { hasTempering: true }),
    ])
    expect(d[0].services).toEqual([])
  })

  it('позиции без материала или толщины не ломают счёт и не попадают в группы', () => {
    const d = buildCorpusDefaults([
      ...many(35, { hasTempering: true }),
      { materialId: null, thickness: 8, hasTempering: true },
      { materialId: 53, thickness: null, hasTempering: true },
      { materialId: 0, thickness: 8, hasTempering: true },
    ])
    expect(d).toHaveLength(1)
    expect(d[0].n).toBe(35)
  })

  it('подпись всегда со знаменателем, а без правила её нет', () => {
    const on = buildCorpusDefaults(many(40, { hasTempering: true }))[0]
    expect(temperingHint(on)).toBe('закалка стоит в 40 из 40 похожих позиций')
    const off = buildCorpusDefaults(many(40, { hasTempering: false }))[0]
    expect(temperingHint(off)).toBe('закалка не стоит в 40 из 40 похожих позиций')
    const mid = buildCorpusDefaults([...many(20, { hasTempering: true }), ...many(20, { hasTempering: false })])[0]
    expect(temperingHint(mid)).toBeNull()
    expect(temperingHint(null)).toBeNull()
  })
})
