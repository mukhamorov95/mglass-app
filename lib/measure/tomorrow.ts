// Вечернее задание замерщику на завтра — то, что раньше писали руками каждый вечер.
// Чистая сборка текста (HTML-режим Telegram), отправку делает крон
// app/api/cron/measure-tomorrow. Телефон и адрес — только своему замерщику.

import { formatMeasureWhen, splitScope, tidy } from '@/lib/measure/message'

export type TomorrowRow = {
  id: number
  deal_number: string | null
  client_name: string | null
  phone: string | null
  address: string | null
  scope: string | null
  notes: string | null
  visit_price: number | string | null
  payer: string | null
  is_repeat: boolean | null
  scheduled_at: string
  duration_min: number | null
}

export const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function buildTomorrowMessage(p: { name: string; rows: TomorrowRow[]; routeUrl: string | null; cabinetUrl: string }): string {
  const rows = [...p.rows].sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))
  const first = rows[0] ? formatMeasureWhen(rows[0].scheduled_at).split(',')[0] : ''
  const head = `📏 <b>${escHtml(tidy(p.name) || 'Замерщик')}, задание на завтра (${escHtml(first)})</b> — замеров: ${rows.length}`
  const blocks = rows.map((r, i) => {
    const when = formatMeasureWhen(r.scheduled_at, r.duration_min).split(', ').slice(1).join(', ')
    const lines = [`<b>${i + 1}. ${escHtml(when)}</b> · ${r.is_repeat ? '🔁 повторный · ' : ''}${escHtml(tidy(r.deal_number) || `#${r.id}`)} · ${escHtml(tidy(r.client_name))}`]
    if (tidy(r.phone)) lines.push(`📞 ${escHtml(tidy(r.phone))}`)
    if (tidy(r.address)) lines.push(`📍 ${escHtml(tidy(r.address))}`)
    const scope = splitScope(r.scope)
    if (scope.length) lines.push(`📏 ${escHtml(scope.join('; '))}`)
    if (tidy(r.notes)) lines.push(`💬 ${escHtml(tidy(r.notes))}`)
    const price = Number(String(r.visit_price ?? '').replace(/\s/g, '')) || 0
    if (price > 0 || tidy(r.payer)) lines.push(`💰 ${price > 0 ? `${price.toLocaleString('ru-RU')} ₽` : 'цена не указана'}${tidy(r.payer) ? ` · платит ${escHtml(tidy(r.payer))}` : ''}`)
    return lines.join('\n')
  })
  const tail = [
    p.routeUrl ? `🗺 <a href="${escHtml(p.routeUrl)}">Маршрут дня</a>` : null,
    `Кабинет: ${escHtml(p.cabinetUrl)}`,
    'Перед выездом предупредите клиента — кнопка «Предупредить клиента» в кабинете.',
  ].filter(Boolean).join('\n')
  return [head, ...blocks, tail].join('\n\n')
}
