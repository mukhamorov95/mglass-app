import { describe, it, expect } from 'vitest'
import { clientItemName, toClientChoices } from '@/lib/configurator/clientNames'

const CODE = /FD[A-Z]*-\d|КП-0|КУ-0|РД-0|UT-\d|Dessau|Balge|★/

describe('клиентские названия фурнитуры', () => {
  it('бюджет: петля, ручка, уплотнитель — без артикулов', () => {
    expect(clientItemName('hinge', 'hinge-glass', 'Петля Европа FDP-115 стекло-стекло 180° без крыш')).toBe('Петля стекло–стекло 180°, без крышки')
    expect(clientItemName('handle', 'handle-knob', 'Ручка кноб FDR-30 квадратная, алюминий/хром')).toBe('Ручка-кноб')
    expect(clientItemName('handle', 'handle-bar', 'Ручка скоба FDR-76, 20х10х200 мм, нержавейка/чер')).toBe('Ручка-скоба')
    expect(clientItemName('seal-magnet', undefined, 'Уплотнитель ПРЕМИУМ магнитный 180° черный 2')).toBe('Уплотнитель магнитный, чёрный')
    expect(clientItemName('tube', undefined, 'Труба FDT-352, 30х10х1')).toBe('Труба / штанга')
    expect(clientItemName('hinge', 'pivot', 'Петля Афродита FDP-234 стекло-стекло 135° с крыш')).toBe('Петля стекло–стекло 135°, с крышкой')
    expect(clientItemName('mount-wall', undefined, 'Крепление FDC-38 трубы 30х10 к стене 90°-180°, н')).toBe('Крепление к стене 90°–180°')
    expect(clientItemName('mount-glass', undefined, 'Держатель стекла FDC-33 торцевой 30х10 горизонта')).toBe('Крепление к стеклу, торцевой')
  })

  it('премиум: название из одного артикула → по роли и форме', () => {
    expect(clientItemName('hinge', 'hinge-glass', 'Dessau-135/CP')).toBe('Петля стекло–стекло')
    expect(clientItemName('mount-wall', undefined, 'КП-002/Pss')).toBe('Крепление к стене')
  })

  it('варианты одной роли различаются, ходовая остаётся по умолчанию', () => {
    const c = toClientChoices({
      variants: [{ role: 'handle', label: 'Ручка распашной', options: [
        { itemId: 'a', name: 'Ручка кноб FDR-30 квадратная, алюминий/хром', shape: 'handle-knob', primary: true },
        { itemId: 'b', name: 'Ручка кноб FDR-30 квадратная, нержавейка/полиров', shape: 'handle-knob', primary: false },
        { itemId: 'c', name: 'Ручка скоба FDR-76', shape: 'handle-bar', primary: false },
      ] }],
      forms: [{ role: 'hinge', itemId: 'h', name: 'Петля Европа FDP-115', shape: 'hinge-glass' }],
      quantities: [],
    })
    expect(c.variants[0].options.map(o => o.name)).toEqual(['Ручка-кноб · вариант 1', 'Ручка-кноб · вариант 2', 'Ручка-скоба'])
    expect(c.variants[0].options[0].primary).toBe(true)
    expect(JSON.stringify(c)).not.toMatch(CODE)
  })
})
