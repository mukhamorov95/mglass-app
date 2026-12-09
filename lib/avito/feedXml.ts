// XML автозагрузки Авито: из карточек объявлений — файл, который Авито забирает по ссылке
// и публикует сам, без единого нажатия в кабинете.
//
// Формат снят с живой документации Авито 04.12.2026 (www.avito.ru/autoload/documentation и
// /documentation/templates), разбор и ссылки — docs/avito-b2b/AUTOLOAD_FEED.md. Сторонние
// статьи про автозагрузку противоречат документации в именах тегов, поэтому источник один.

export type FeedAd = {
  /** Наш постоянный идентификатор. Менять нельзя: Авито решит, что это новое объявление. */
  id: string
  /** Номер уже размещённого объявления. Нужен, когда объявление подавали руками, иначе дубль. */
  avitoId?: number
  title: string
  description: string
  address: string
  /** Рублями, целым. У услуг необязательна. */
  price?: number | null
  /** Прямые HTTPS-ссылки на фото. Авито берёт не больше 10. */
  images: string[]
  /** Поля категории: Category, ServiceType… Порядок в файле значения не имеет. */
  params: Record<string, string>
  /**
   * Цена целевого действия (ручной режим). Работает только на тарифе с оплатой за целевые
   * действия, и только если заданы оба поля: по документации частично заполненная настройка
   * не включается и не выключается.
   *
   * `options` — «Регион|Цена|Лимит на день» вертикальной чертой без пробелов; регион
   * публикации объявления не пишется, поэтому `|8|100` значит «в своём регионе, 8 ₽ за
   * действие, не больше 100 ₽ в день». Лимит обязан быть больше цены: без лимита с аванса
   * постепенно списывается всё, что на нём есть.
   */
  promo?: { mode: 'Manual' | 'Auto_1' | 'Auto_7' | 'Auto_30'; options: string }
  /**
   * Способ размещения. `Single` — разовое платное размещение: оплата с кошелька Авито,
   * а не из тарифа. Нужно, когда тариф не покрывает категорию объявления.
   */
  listingFee?: 'Single'
}

const MAX_IMAGES = 10
const MAX_TITLE = 100
const MAX_DESCRIPTION = 7500
const MAX_ADDRESS = 256

/**
 * Экранирование текстового узла. CDATA намеренно не используем: по документации перенос
 * строки внутри CDATA превращается в <br>, и пустая строка между абзацами удваивает отступ.
 */
function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escAttr(s: string): string {
  return esc(s).replace(/"/g, '&quot;')
}

export function validateAd(ad: FeedAd): string[] {
  const errors: string[] = []
  if (!ad.id) errors.push('нет Id')
  if (ad.id.length > 100) errors.push('Id длиннее 100 знаков')
  if (!ad.title) errors.push('нет Title')
  if (ad.title.length > MAX_TITLE) errors.push(`Title длиннее ${MAX_TITLE} знаков`)
  if (!ad.description) errors.push('нет Description')
  if (ad.description.length > MAX_DESCRIPTION) errors.push(`Description длиннее ${MAX_DESCRIPTION} знаков`)
  if (!ad.address) errors.push('нет Address')
  if (ad.address.length > MAX_ADDRESS) errors.push(`Address длиннее ${MAX_ADDRESS} знаков`)
  // Фото обязательны в каждой категории: объявление без них Авито не примет.
  if (!ad.images.length) errors.push('нет ни одной фотографии')
  for (const url of ad.images) {
    if (!/^https?:\/\//.test(url)) errors.push(`ссылка на фото не http(s): ${url}`)
  }
  if (!ad.params.Category) errors.push('нет Category')
  if (ad.price != null && !Number.isInteger(ad.price)) errors.push('Price не целое число')
  if (ad.promo) {
    if (!ad.promo.options) errors.push('Promo без PromoManualOptions: настройка не включится')
    if (ad.promo.mode === 'Manual') {
      // «Регион|Цена|Лимит»: регион может быть пустым, цена и лимит — целые, лимит > цены.
      const parts = ad.promo.options.split('|')
      if (parts.length !== 3) {
        errors.push(`PromoManualOptions должен быть «Регион|Цена|Лимит»: ${ad.promo.options}`)
      } else {
        const [regionRaw, priceRaw, limitRaw] = parts
        // Пустой регион Авито считает незаполненным параметром (ошибка 1706) везде, где
        // в категории регион вообще можно указать — то есть во всех наших рубриках.
        if (!regionRaw.trim()) errors.push('PromoManualOptions без региона: Авито отклонит ставку (1706)')
        const price = Number(priceRaw)
        const limit = Number(limitRaw)
        if (!/^\d+$/.test(priceRaw)) errors.push('цена целевого действия не целое число')
        else if (!/^\d+$/.test(limitRaw)) errors.push('лимит на день не целое число')
        else if (limit <= price) errors.push(`лимит на день (${limit}) должен быть больше цены (${price})`)
      }
    }
  }
  return errors
}

function adXml(ad: FeedAd): string {
  const lines = [`    <Id>${esc(ad.id)}</Id>`]
  if (ad.avitoId != null) lines.push(`    <AvitoId>${ad.avitoId}</AvitoId>`)
  lines.push(`    <Title>${esc(ad.title)}</Title>`)
  lines.push(`    <Description>${esc(ad.description)}</Description>`)
  lines.push(`    <Address>${esc(ad.address)}</Address>`)
  if (ad.price != null) lines.push(`    <Price>${ad.price}</Price>`)
  for (const [key, value] of Object.entries(ad.params)) {
    lines.push(`    <${key}>${esc(value)}</${key}>`)
  }
  lines.push('    <Images>')
  for (const url of ad.images.slice(0, MAX_IMAGES)) {
    lines.push(`      <Image url="${escAttr(url)}" />`)
  }
  lines.push('    </Images>')
  if (ad.listingFee) lines.push(`    <ListingFee>${ad.listingFee}</ListingFee>`)
  if (ad.promo) {
    lines.push(`    <Promo>${ad.promo.mode}</Promo>`)
    const tag = ad.promo.mode === 'Manual' ? 'PromoManualOptions' : 'PromoAutoOptions'
    lines.push(`    <${tag}>${esc(ad.promo.options)}</${tag}>`)
  }
  return `  <Ad>\n${lines.join('\n')}\n  </Ad>`
}

/**
 * Файл целиком. Объявление, которого в файле нет, Авито переносит в архив, поэтому пустой
 * файл снял бы все объявления разом: на пустом наборе бросаем ошибку, а не отдаём файл.
 */
export function buildFeed(ads: FeedAd[]): string {
  if (!ads.length) throw new Error('пустой фид снял бы все объявления с публикации')
  const seen = new Set<string>()
  for (const ad of ads) {
    if (seen.has(ad.id)) throw new Error(`Id повторяется: ${ad.id}`)
    seen.add(ad.id)
    const errors = validateAd(ad)
    if (errors.length) throw new Error(`объявление ${ad.id}: ${errors.join('; ')}`)
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Ads formatVersion="3" target="Avito.ru">',
    ...ads.map(adXml),
    '</Ads>',
    '',
  ].join('\n')
}
