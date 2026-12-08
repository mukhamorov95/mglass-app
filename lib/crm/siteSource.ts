// С какого сайта клиент написал в мессенджер. Кнопки WhatsApp и Telegram на сайтах ведут на
// линию 925 (Wazzup «MGlass 1») с готовым текстом «… Пишу с сайта <домен> …» (решение владельца
// 08.12.2026). По этому тексту во входящем сообщении CRM приложения ставит клиенту источник —
// сайт. В amoCRM ничего не пишется.
//
// Клиент может стереть текст перед отправкой: тогда источника нет, менеджер ставит его сам.
// MAX готовый текст по ссылке не передаёт — у MAX источник по кнопке не определить.

// «с сайта mglass.pro», «С сайта www.mglass-zerkala.ru», «с сайта: mglass.pro/peregorodki»
const SITE_RE = /с\s+сайта[\s:«"]*((?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})/i

export function siteFromText(text: string | null | undefined): string | null {
  if (!text) return null
  const m = SITE_RE.exec(text)
  if (!m) return null
  return m[1].toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '')
}

// Как источник называется в CRM: тег сделки и подпись во «Входящих».
export const siteSourceLabel = (site: string) => `Сайт ${site}`
