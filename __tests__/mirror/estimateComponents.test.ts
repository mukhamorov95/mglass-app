import { expect, it } from 'vitest'
import { calcMirrorQuote, type MirrorComponent } from '@/lib/mirror/mirrorQuote'

it('учитывает нагреватели на каждое зеркало и называет недостающую температуру ленты', () => {
  const component = { id: 1, voltage: 220, power_per_meter: null, max_power: null, unit: 'шт', pack_length_m: null }
  const components: MirrorComponent[] = [
    { ...component, component_type: 'heating', name: 'Нагреватель A', cost_price: 50 },
    { ...component, id: 2, component_type: 'led_strip', voltage: 12, name: 'Лента 4500K', cost_price: 70 },
  ]
  const quote = calcMirrorQuote({
    width: 900, height: 800, quantity: 2, glassCost: 500, shape: 'rect', lightMode: 'aura',
    sides: { top: true, bottom: true, left: true, right: true }, voltage: 12, control: 'none',
    frame: 'none', kelvin: 4000, heating: { name: 'Нагреватель A', perMirror: 3 },
  }, components, {})
  expect(quote.lines.find(line => line.role === 'heating')).toMatchObject({ qty: 6, total: 300 })
  expect(quote.lines.some(line => line.role === 'led_strip')).toBe(false)
  expect(quote.missing).toContainEqual({ role: 'led_strip', label: 'Лента 4000 K 12 V', reason: 'нет позиции' })
})
