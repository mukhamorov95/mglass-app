// Вечернее «задание на завтра» монтажнику в Telegram (docs/installations/INSTALLER_CABINET.md, К5).
// Раньше офис писал его руками каждый вечер. Текст — тот же порядок, что в кабинете:
// время, заказ, изделие, клиент, телефон, адрес, пропуск. Денег нет.

import type { Trip } from './installers'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const WD = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота']
const MON = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
export const longDate = (d: string) => { const x = new Date(d + 'T00:00:00Z'); return `${WD[x.getUTCDay()]}, ${x.getUTCDate()} ${MON[x.getUTCMonth()]}` }

const KIND: Record<Trip['kind'], string> = { install: '', claim: ' · рекламация', rework: ' · доделка', stage: ' · этап' }

export function tomorrowText(name: string, date: string, trips: Trip[], hanging: number, cabinetUrl: string): string {
  const head = `<b>${esc(name)}, задание на завтра</b>\n${longDate(date)}`
  const body = trips.map((t, i) => {
    const time = [t.time_from, t.time_to].filter(Boolean).join('–') || 'время уточнить'
    return [
      `\n<b>${i + 1}. ${esc(time)}</b> · № ${esc(t.order_no)}${KIND[t.kind]}`,
      t.title ? esc(t.title) : null,
      t.client_name ? `👤 ${esc(t.client_name)}` : null,
      t.phone ? `📞 ${esc(t.phone)}${t.contact_before ? ` (позвонить ${esc(t.contact_before)})` : ''}` : null,
      t.address ? `📍 ${esc(t.address)}` : null,
      t.entry_note ? `🔑 ${esc(t.entry_note)}` : null,
      t.comment ? `💬 ${esc(t.comment)}` : null,
      t.crew_members && t.crew_members.length > 1 ? `Едут: ${esc(t.crew_members.join(', '))}` : null,
    ].filter(Boolean).join('\n')
  }).join('\n')
  const tail = [
    hanging ? `\n⚠️ Не закрыто прошлых выездов: ${hanging}. Отметьте в кабинете.` : null,
    `\nКабинет: ${cabinetUrl}`,
  ].filter(Boolean).join('\n')
  return `${head}\n${body}\n${tail}`
}

export type TomorrowReport = { sent: { name: string; trips: number }[]; noTelegram: { name: string; trips: number }[]; orphans: Trip[] }

// Сводка офису: кому ушло, кому не дошло (нет Telegram или учётки), и выезды без людей —
// такой выезд не увидит ни один монтажник.
export function officeText(date: string, r: TomorrowReport): string {
  const lines = [`🔧 <b>Задание на завтра</b> · ${longDate(date)}`]
  lines.push(r.sent.length ? `Отправлено: ${r.sent.map(s => `${esc(s.name)} (${s.trips})`).join(', ')}` : 'Никому не отправлено')
  if (r.noTelegram.length) lines.push(`⚠️ Не дошло — нет Telegram или учётки: ${r.noTelegram.map(s => `${esc(s.name)} (${s.trips})`).join(', ')}. Напишите им сами.`)
  if (r.orphans.length) lines.push(`⚠️ Выезды без монтажника: ${r.orphans.map(t => `№ ${esc(t.order_no)}`).join(', ')} — откройте «Монтажи» и отметьте, кто едет.`)
  return lines.join('\n')
}
