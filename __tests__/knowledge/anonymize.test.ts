import { describe, it, expect } from 'vitest'
import { anonymize, piiLeftovers } from '@/lib/knowledge/anonymize'

describe('обезличивание переписки', () => {
  it('телефон, почта, ссылка', () => {
    const t = anonymize('Мой номер +7 (999) 123-45-67, почта a.b@mail.ru, сайт https://example.com/x')
    expect(t).toBe('Мой номер [тел], почта [почта], сайт [ссылка]')
  })
  it('паспорт из сообщения для договора', () => {
    const t = anonymize('Паспорт 4015 № 454842 дата выдачи 15 апреля. Код подразделения 780-084')
    expect(t).not.toMatch(/454842|780-084/)
    expect(t).toContain('[паспорт]')
  })
  it('ФИО полностью', () => {
    expect(anonymize('Договор на Иванова Мария Петровна')).toContain('[ФИО]')
  })
  it('адрес и квартира', () => {
    const t = anonymize('Москва, ул. Народного ополчения, дом 15, кв 370')
    expect(t).not.toMatch(/ополчения|370/)
  })
  it('имя в обращении → «Клиент», смысл фразы сохраняется', () => {
    expect(anonymize('Ольга, добрый день🤗 Направляю чертёж')).toBe('Клиент, добрый день🤗 Направляю чертёж')
    expect(anonymize('Олег Викторович, добрый день')).toBe('Клиент, добрый день')
  })
  it('размеры и цены не трогает', () => {
    const s = 'душевая 1000*1200/2000 мм, стекло 8 мм — 58 400 р, замер 2500 рублей'
    expect(anonymize(s)).toBe(s)
  })
  it('piiLeftovers находит остатки', () => {
    expect(piiLeftovers('звоните 89991234567')).toContain('телефон или длинный номер')
    expect(piiLeftovers('Замер 2500 ₽, предоплата 70%')).toEqual([])
  })
})
