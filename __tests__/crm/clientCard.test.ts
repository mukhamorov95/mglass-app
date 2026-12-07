import { describe, expect, it } from 'vitest'
import { cleanName, hasPassport, nowLine, paidInChat, type NowInput, type PaidItem } from '@/lib/crm/clientCard'

const base: NowInput = { state: 'none', waitingNew: false, waitText: null, ballDays: null, task: null, aiNext: null }

describe('cleanName', () => {
  it('пропускает настоящие имена', () => {
    expect(cleanName('Марина')).toBe('Марина')
    expect(cleanName(' ЖК Лесной, Ольга ')).toBe('ЖК Лесной, Ольга')
  })
  it('отбрасывает служебные', () => {
    for (const n of ['Пропущенный 79291234567', 'Входящий звонок', '+7 929 123-45-67', '79291234567', 'Wazzup контакт', 'Новый контакт', '', null]) {
      expect(cleanName(n)).toBeNull()
    }
  })
})

describe('hasPassport', () => {
  it('находит паспорт', () => {
    expect(hasPassport('Паспортные данные:\nИванова Анна,\nсерия 4509 номер 313182')).toBe(true)
    expect(hasPassport('серия 45 09 № 313182, выдан ...')).toBe(true)
    expect(hasPassport('паспорт 4509 313182')).toBe(true)
  })
  it('не путает с размерами и телефонами', () => {
    expect(hasPassport('проём 1200 на 1950, высота 2100')).toBe(false)
    expect(hasPassport('мой номер 79291234567')).toBe(false)
    expect(hasPassport('пришлите паспорт изделия')).toBe(false)
    expect(hasPassport(null)).toBe(false)
  })
})

describe('nowLine', () => {
  it('пропущенный — первым', () => {
    expect(nowLine({ ...base, state: 'missed', ballDays: 5 }).title).toBe('Пропущенный звонок — перезвонить')
  })
  it('ждёт ответа — с цитатой, паспорт не цитирует', () => {
    const a = nowLine({ ...base, state: 'waiting', waitingNew: true, waitText: 'Сколько стоит душевая 900 на 1900?' })
    expect(a.title).toBe('Новый клиент ждёт ответа')
    expect(a.detail).toContain('душевая')
    const b = nowLine({ ...base, state: 'waiting', waitText: 'паспорт: серия 4509 номер 313182' })
    expect(b.detail).toBe('Клиент прислал паспортные данные')
  })
  it('просроченное дело важнее мяча у клиента', () => {
    expect(nowLine({ ...base, ballDays: 4, task: { title: 'Позвонить', due: 'вчера', late: true } }).tone).toBe('red')
  })
  it('мяч у клиента', () => {
    expect(nowLine({ ...base, ballDays: 4 }).title).toBe('Мяч у клиента 4 дн. — напомнить о себе')
  })
  it('без сигналов — сводка или «ничего не горит»', () => {
    expect(nowLine({ ...base, aiNext: 'Отправить договор' }).title).toBe('Отправить договор')
    expect(nowLine(base).title).toBe('Ничего не горит')
  })
})

describe('paidInChat', () => {
  const now = Date.parse('2026-12-08T12:00:00Z')
  const m = (direction: 'in' | 'out', text: string, daysAgo = 1): PaidItem => ({ direction, kind: 'message', text, occurred_at: new Date(now - daysAgo * 86_400_000).toISOString() })
  it('наше подтверждение', () => {
    expect(paidInChat([m('out', 'Марина, оплату получили\nДушевую запускаем в работу')], now)).not.toBeNull()
    expect(paidInChat([m('out', 'Предоплата поступила, спасибо')], now)).not.toBeNull()
    expect(paidInChat([m('out', 'Получили вашу оплату')], now)).not.toBeNull()
  })
  it('клиент оплатил', () => {
    expect(paidInChat([m('in', 'Я оплатила, пересылаю чек')], now)).not.toBeNull()
    expect(paidInChat([m('in', 'перевели аванс')], now)).not.toBeNull()
  })
  it('не оплата', () => {
    expect(paidInChat([m('in', 'клиентка сейчас оплатит и я перешлю платёжку')], now)).toBeNull()
    expect(paidInChat([m('in', 'мы ещё не оплатили')], now)).toBeNull()
    expect(paidInChat([m('out', 'Как получите оплату — сообщите')], now)).toBeNull()
    expect(paidInChat([m('out', 'Счёт на оплату во вложении')], now)).toBeNull()
    expect(paidInChat([m('in', 'вычтем 2500 за замер, она его уже оплатила')], now)).toBeNull()
    expect(paidInChat([m('in', 'предупрежу клиентку, чтобы она прорабу перевела денег')], now)).toBeNull()
  })
  it('старше окна — не считается', () => {
    expect(paidInChat([m('out', 'оплату получили', 45)], now)).toBeNull()
  })
  it('в «Что сейчас» — после ждущего ответа, до просроченного дела', () => {
    expect(nowLine({ ...base, paidStage: 'Счёт выставлен', task: { title: 'x', due: 'вчера', late: true } }).title).toContain('В переписке оплата')
    expect(nowLine({ ...base, state: 'waiting', paidStage: 'Счёт выставлен' }).title).toBe('Клиент ждёт ответа')
  })
})
