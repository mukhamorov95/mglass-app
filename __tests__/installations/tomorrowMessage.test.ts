import { describe, it, expect } from 'vitest'
import { tomorrowText, officeText, longDate } from '@/lib/installations/tomorrowMessage'
import type { Trip } from '@/lib/installations/installers'

const trip = (p: Partial<Trip>): Trip => ({
  id: 1, order_no: '0001-1', order_nos: null, title: null, client_name: null, phone: null, address: null,
  entry_note: null, scheduled_date: '2026-12-09', time_from: null, time_to: null, contact_before: null, comment: null,
  status: 'planned', kind: 'install', crew_members: null, crew_name: null, result_note: null, closed_by: null, closed_at: null,
  ...p,
})

describe('tomorrowText', () => {
  it('выезды по порядку, экранирует HTML, без денег', () => {
    const t = tomorrowText('Арген', '2026-12-09', [
      trip({ time_from: '10:00', time_to: '11:00', order_no: '0915-4', title: 'Душевая <стекло>', phone: '8999', contact_before: 'за 30 минут', address: 'ул. Тестовая, 1', kind: 'rework', crew_members: ['Арген', 'Женя'] }),
      trip({ order_no: '0920-1' }),
    ], 2, 'https://app.example/installer')
    expect(t).toContain('задание на завтра')
    expect(t).toContain('среда, 9 декабря')
    expect(t).toContain('<b>1. 10:00–11:00</b> · № 0915-4 · доделка')
    expect(t).toContain('Душевая &lt;стекло&gt;')
    expect(t).toContain('📞 8999 (позвонить за 30 минут)')
    expect(t).toContain('Едут: Арген, Женя')
    expect(t).toContain('<b>2. время уточнить</b>')
    expect(t).toContain('Не закрыто прошлых выездов: 2')
    expect(t).not.toMatch(/₽|сумм/i)
  })
})

describe('officeText', () => {
  it('кому ушло, кому нет, выезды без людей', () => {
    const t = officeText('2026-12-09', { sent: [{ name: 'Арген', trips: 3 }], noTelegram: [{ name: 'Вова', trips: 1 }], orphans: [trip({ order_no: '0999-1' })] })
    expect(t).toContain('Отправлено: Арген (3)')
    expect(t).toContain('Вова (1)')
    expect(t).toContain('№ 0999-1')
  })
  it('longDate', () => { expect(longDate('2026-12-14')).toBe('понедельник, 14 декабря') })
})
