import { describe, it, expect } from 'vitest'
import { stripMarkup, dropFiller, dropRepeatedFacts, polishReply } from '@/lib/ai-tools/avitoGuards'

describe('stripMarkup', () => {
  it('режет утёкшую разметку инструмента', () => {
    const r = stripMarkup('Замер бесплатный при заказе.</parameter>\n<parameter name="handoff">false')
    expect(r.leaked).toBe(true)
    expect(r.text).toBe('Замер бесплатный при заказе.')
  })
  it('чистый текст не трогает', () => {
    expect(stripMarkup('Какой размер проёма?')).toEqual({ text: 'Какой размер проёма?', leaked: false })
  })
})

describe('dropFiller', () => {
  it('убирает пересказ в начале', () => {
    expect(dropFiller('Понял — одна створка глухая, вторая распашная. Какая ширина проёма?'))
      .toBe('Какая ширина проёма?')
  })
  it('убирает оговорки', () => {
    expect(dropFiller('Не хочу называть цену наугад. Пришлите размеры, посчитаю.'))
      .toBe('Пришлите размеры, посчитаю.')
  })
  it('вопрос не трогает', () => {
    expect(dropFiller('Понял, а какая высота?')).toBe('Понял, а какая высота?')
  })
  it('одно предложение оставляет как есть', () => {
    expect(dropFiller('Понял.')).toBe('Понял.')
  })
})

describe('dropRepeatedFacts', () => {
  it('не повторяет сумму, уже названную ботом', () => {
    expect(dropRepeatedFacts('Замер стоит 2500 ₽. Когда удобно?', ['Выезд замерщика — 2 500 ₽.']))
      .toBe('Когда удобно?')
  })
  it('новую сумму оставляет', () => {
    expect(dropRepeatedFacts('Доставка 1500 ₽. Когда удобно?', ['Замер 2500 ₽.']))
      .toBe('Доставка 1500 ₽. Когда удобно?')
  })
})

describe('polishReply', () => {
  it('собирает все стражи', () => {
    const r = polishReply('Принято. Замер 2500 ₽. Какой адрес?</parameter>', ['Замер 2500 ₽.'])
    expect(r.text).toBe('Какой адрес?')
    expect(r.leaked).toBe(true)
    expect(r.changed).toBe(true)
  })
  it('чистый ответ не меняет', () => {
    const r = polishReply('Какой размер зеркала?')
    expect(r).toEqual({ text: 'Какой размер зеркала?', leaked: false, changed: false })
  })
  it('только разметка — пустой текст', () => {
    expect(polishReply('<parameter name="x">').text).toBe('')
  })
})
