import { describe, it, expect } from 'vitest'
import { countStage, stageCountText, freePieces, resolvePieces, piecesToUndo } from '@/lib/production/pieceMarks'

// Разбор заказа 05905: позиция 12 — 39 листов, упаковано 20.
const TOTAL = 39

describe('countStage', () => {
  it('частичная готовность — это состояние, а не ошибка', () => {
    const c = countStage(TOTAL, 20)
    expect(c).toMatchObject({ total: 39, done: 20, left: 19, full: false, partial: true })
  })

  it('ноль и полный счёт частичными не считаются', () => {
    expect(countStage(TOTAL, 0).partial).toBe(false)
    expect(countStage(TOTAL, 39)).toMatchObject({ full: true, partial: false, left: 0 })
  })

  it('отмечено больше, чем есть, — зажимается, а не уходит в минус', () => {
    expect(countStage(TOTAL, 50)).toMatchObject({ done: 39, left: 0, full: true })
    expect(countStage(TOTAL, -3)).toMatchObject({ done: 0, left: 39 })
  })

  it('пустое и нулевое количество — один лист, а не ноль', () => {
    expect(countStage(0, 0).total).toBe(1)
    expect(countStage(NaN, 0).total).toBe(1)
  })
})

describe('stageCountText', () => {
  it('человек читает остаток, а не только сделанное', () => {
    expect(stageCountText(countStage(TOTAL, 20))).toBe('20 из 39 · осталось 19')
    expect(stageCountText(countStage(TOTAL, 39))).toBe('39 из 39 · готово')
    expect(stageCountText(countStage(TOTAL, 0))).toBe('0 из 39')
  })

  it('позиция из одного листа не превращается в «1 из 1»', () => {
    expect(stageCountText(countStage(1, 1))).toBe('готово')
    expect(stageCountText(countStage(1, 0))).toBe('не отмечено')
  })
})

describe('freePieces', () => {
  it('свободные — это дыры, а не хвост', () => {
    expect(freePieces(5, [3])).toEqual([1, 2, 4, 5])
    expect(freePieces(5, [1, 2, 3, 4, 5])).toEqual([])
  })
})

describe('resolvePieces', () => {
  it('скан наклейки с номером отмечает ровно свой лист', () => {
    expect(resolvePieces({ total: TOTAL, taken: [1, 2], piece: 7 })).toMatchObject({ pieces: [7] })
  })

  it('повторный скан того же листа — «уже отмечен», а не второй факт', () => {
    expect(resolvePieces({ total: TOTAL, taken: [7], piece: 7 })).toMatchObject({ pieces: [], alreadyDone: true })
  })

  it('лист вне позиции не отмечается', () => {
    expect(resolvePieces({ total: TOTAL, taken: [], piece: 40 }).pieces).toEqual([])
    expect(resolvePieces({ total: TOTAL, taken: [], piece: 0 }).pieces).toEqual([])
  })

  it('старая наклейка без номера листа берёт первый свободный', () => {
    expect(resolvePieces({ total: TOTAL, taken: [1, 2, 3], piece: null, count: 1 })).toMatchObject({ pieces: [4] })
  })

  it('ручной ввод «20 штук» занимает первые 20 свободных', () => {
    const r = resolvePieces({ total: TOTAL, taken: [], count: 20 })
    expect(r.pieces).toHaveLength(20)
    expect(r.pieces[0]).toBe(1)
    expect(r.pieces[19]).toBe(20)
    expect(r.clamped).toBe(false)
  })

  it('ввод больше остатка — берём остаток и говорим об этом', () => {
    const taken = Array.from({ length: 35 }, (_, i) => i + 1)
    const r = resolvePieces({ total: TOTAL, taken, count: 10 })
    expect(r.pieces).toEqual([36, 37, 38, 39])
    expect(r.clamped).toBe(true)
  })

  it('свободных нет — ничего не отмечаем', () => {
    const taken = Array.from({ length: TOTAL }, (_, i) => i + 1)
    expect(resolvePieces({ total: TOTAL, taken, count: 5 })).toMatchObject({ pieces: [], alreadyDone: true })
  })
})

describe('piecesToUndo', () => {
  it('откат возвращает к ровному числу, а не дырявит середину', () => {
    const taken = Array.from({ length: 20 }, (_, i) => i + 1)
    expect(piecesToUndo(taken, 6)).toEqual([20, 19, 18, 17, 16, 15])
  })

  it('откат больше отмеченного гасит всё, что есть', () => {
    expect(piecesToUndo([2, 5], 10)).toEqual([5, 2])
  })
})

describe('последовательность из разговора в цехе', () => {
  it('20 из 39 → ещё 6 → 26 из 39, ни один лист не посчитан дважды', () => {
    let taken: number[] = []

    const first = resolvePieces({ total: TOTAL, taken, count: 20 })
    taken = [...taken, ...first.pieces]
    expect(stageCountText(countStage(TOTAL, taken.length))).toBe('20 из 39 · осталось 19')

    const second = resolvePieces({ total: TOTAL, taken, count: 6 })
    taken = [...taken, ...second.pieces]
    expect(stageCountText(countStage(TOTAL, taken.length))).toBe('26 из 39 · осталось 13')

    expect(new Set(taken).size).toBe(taken.length)
    expect(countStage(TOTAL, taken.length).full).toBe(false)
  })
})
