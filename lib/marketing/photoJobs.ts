// Фоторедактор по расписанию: билеты на кадр и правила приёма результата.
//
// Сессия агента (облачная, по расписанию) не держит ключей: ни service-role Supabase,
// ни токена Яндекс Диска. Она берёт кадр через коннектор Supabase —
// select * from photo_editor_take(3) — и получает билет. По билету сервер отдаёт ссылку
// на исходник и принимает обработанный кадр. Билет одноразовый и живёт 3 часа: кто не
// может писать в базу, тот не получит ни одного кадра.

export const PHOTO_BUCKET = 'marketing-photos'

/** Папка обработанных фото на Яндекс Диске (правило владельца 09.12.2026). */
export const DISK_PROCESSED_ROOT = 'disk:/Маркетинг/Фото для сайтов — обработанные'

/** Сайт, на который в первую очередь идёт кадр изделия. */
export function siteForProduct(product: string | null | undefined): 'zerkala' | 'pro' | 'peregorodki' {
  if (product === 'зеркало') return 'zerkala'
  if (product === 'перегородка' || product === 'ограждение') return 'peregorodki'
  return 'pro'
}

const DISK_SITE_FOLDER = { zerkala: 'mglass-zerkala.ru', pro: 'mglass.pro', peregorodki: 'перегородки' } as const

const SLUG_BY_PRODUCT: Record<string, string> = {
  'зеркало': 'zerkalo', 'душевая': 'dushevaya', 'перегородка': 'peregorodka', 'ограждение': 'ograzhdenie',
}

/** Имя файла: латиницей, по изделию и номеру кадра — как в assets/photos сайтов. */
export function processedFileName(product: string | null | undefined, tgMessageId: number | string): string {
  const base = SLUG_BY_PRODUCT[product ?? ''] ?? 'foto'
  return `${base}-${String(tgMessageId).replace(/[^0-9a-z-]/gi, '')}.jpg`
}

export function storagePathFor(product: string | null | undefined, tgMessageId: number | string): string {
  return `${siteForProduct(product)}/${processedFileName(product, tgMessageId)}`
}

export function diskPathFor(product: string | null | undefined, tgMessageId: number | string): string {
  return `${DISK_PROCESSED_ROOT}/${DISK_SITE_FOLDER[siteForProduct(product)]}/${processedFileName(product, tgMessageId)}`
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isTicket = (s: unknown): s is string => typeof s === 'string' && UUID_RE.test(s)

/**
 * Ссылку на обработанный кадр сервер скачивает сам — значит, адрес не должен вести во
 * внутреннюю сеть. Только https, только доменное имя (не IP), без порта и логина.
 */
export function isSafeImageUrl(raw: unknown): boolean {
  if (typeof raw !== 'string' || raw.length > 2000) return false
  let u: URL
  try { u = new URL(raw) } catch { return false }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false
  const host = u.hostname.toLowerCase()
  if (!host.includes('.') || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false
  if (/^[\d.]+$/.test(host) || host.includes(':') || host.startsWith('[')) return false
  return true
}

export const MAX_RESULT_BYTES = 25 * 1024 * 1024

export type PhotoResult =
  | { ticket: string; verdict: 'ok'; image_url: string; caption: string; alt: string; removed: string; diff_pct: number | null }
  | { ticket: string; verdict: 'reject'; note: string }

/** Разбор тела POST /api/agents/photo-editor/result. Ошибка — строка для ответа агенту. */
export function parsePhotoResult(body: unknown): PhotoResult | string {
  if (!body || typeof body !== 'object') return 'нужен JSON'
  const b = body as Record<string, unknown>
  if (!isTicket(b.ticket)) return 'нет билета (ticket из photo_editor_take)'
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  if (b.verdict === 'reject') {
    const note = str(b.note, 500)
    if (!note) return 'при reject нужна причина (note)'
    return { ticket: b.ticket, verdict: 'reject', note }
  }
  if (b.verdict !== 'ok') return 'verdict: ok или reject'
  if (!isSafeImageUrl(b.image_url)) return 'image_url: нужна https-ссылка на готовый кадр'
  const caption = str(b.caption, 300)
  const alt = str(b.alt, 300)
  if (!caption || !alt) return 'нужны caption и alt — по видимому в кадре'
  const diff = typeof b.diff_pct === 'number' && Number.isFinite(b.diff_pct) ? b.diff_pct : null
  return { ticket: b.ticket, verdict: 'ok', image_url: b.image_url as string, caption, alt, removed: str(b.removed, 500), diff_pct: diff }
}
