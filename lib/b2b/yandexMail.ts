import { createHash } from 'node:crypto'
import PostalMime from 'postal-mime'

export const mailbox = 'metal.glass@yandex.ru'

export async function parseInquiry(source: Buffer, uid: string) {
  const mail = await PostalMime.parse(source)
  const from = mail.from?.address?.trim().toLowerCase()
  if (!from || from === mailbox || /^(no-?reply|mailer-daemon|postmaster)@/i.test(from)) return null
  if (mail.headers.some(h => h.key === 'list-unsubscribe' ||
      (h.key === 'auto-submitted' && h.value !== 'no'))) return null
  const subject = mail.subject?.trim() || 'Без темы'
  const body = (mail.text || mail.html?.replace(/<[^>]*>/g, ' ') || '').trim()
  const files = mail.attachments.map(a => a.filename).filter(Boolean).join(', ')
  const content = [subject, body, files].join(' ')
  if (!/просч[её]т|посчита|расч[её]т|рассчита|заявк|заказ|стоимост|коммерческ.{1,12}предлож|цен[ауые]|ст[её]кл|зеркал|черт[её]ж|раскро|душев|(?:^|\s)кп(?=\s|$|[.,])|\.(dxf|dwg|cdr)\b/iu.test(content)) return null
  const key = createHash('sha256').update([mailbox, from, mail.messageId || uid].join('\n')).digest('hex')
  return {
    yandex_message_key: key, source: 'other', status: 'new',
    contact_name: (mail.from?.name || from).slice(0, 150),
    listing: 'Яндекс Почта',
    request: [subject, from, files && 'Вложения в письме: ' + files.slice(0, 500), body.slice(0, 4000)].filter(Boolean).join('\n'),
    chat_url: 'https://mail.yandex.ru/#search?request=' + encodeURIComponent('from:' + from + ' ' + subject.slice(0, 100)),
  }
}
