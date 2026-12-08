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

import { handoffReply, turnBrief } from '@/lib/ai-tools/avitoManagerRuntime'

describe('профиль продажника: передача и брифинг', () => {
  it('при замере Иван не обещает время — подтверждает менеджер', () => {
    const r = handoffReply('Отлично, замер назначен на среду. До встречи!', true, true)
    expect(r).not.toMatch(/назначен/)
    expect(r).toContain('подтвердит время замера')
  })

  it('B2C: после размеров — сверка стекла и фурнитуры', () => {
    const b = turnBrief({ product: true, sizes: true }, {}, 120)
    expect(b).toContain('Иван B2C')
    expect(b).toMatch(/Для уточнения/)
  })

  it('B2B: спрашивает следующий неясный параметр, найденное в тексте не спрашивает', () => {
    const b = turnBrief({ b2b: true, spec_kind: true }, {}, 120, ['стекло'])
    expect(b).toContain('Иван B2B')
    expect(b).toContain('какая толщина')
    expect(b).toContain('уже ясно (не спрашивай): стекло')
  })
})

describe('база продаж как мозг Ивана', () => {
  it('правила Ивана главнее опыта менеджеров: цена, замер, порядок вопросов', async () => {
    const src = (await import('node:fs')).readFileSync('lib/ai-tools/avitoManagerRuntime.ts', 'utf8')
    expect(src).toMatch(/Где база расходится с твоими правилами, главнее правила/)
    expect(src).toMatch(/цену изделия называешь только вилкой/)
  })
})
