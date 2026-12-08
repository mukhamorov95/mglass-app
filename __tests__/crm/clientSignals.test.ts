import { describe, expect, it } from 'vitest'
import { isBallText } from '@/lib/crm/clientSignals'

describe('isBallText — «мяч у клиента» после нашего сообщения', () => {
  it('цена, КП, вопрос — мяч у клиента', () => {
    expect(isBallText('message', 'счет за изготовление стекла по Вашим размерам')).toBe(true)
    expect(isBallText('message', 'Семен, добрый день\nПо стоимости Вы ознакомились ?')).toBe(true)
    expect(isBallText('message', 'как будет время - жду размеры для расчета')).toBe(true)
  })
  it('звонок, смайлик, прощание — не мяч', () => {
    expect(isBallText('call', null)).toBe(false)
    expect(isBallText('message', '❤')).toBe(false)
    expect(isBallText('message', 'Благодарю за обратную связь, ждем.')).toBe(false)
    expect(isBallText('message', 'Ольга,  добрый день! \nВ данный момент закрываю Вашу заявку')).toBe(false)
    expect(isBallText('message', 'Расим, благодарю Вас за обратную связь.')).toBe(false)
  })
})
