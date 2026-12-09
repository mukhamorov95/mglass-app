import { NextResponse } from 'next/server'
import { LISTING_CARDS } from '@/lib/avito/listings.generated'
import { CATEGORY_PARAMS, FEED_ENTRIES, GLASMEN_ADDRESS, PROMO, photoUrls } from '@/lib/avito/feedCategories'
import { buildFeed, type FeedAd } from '@/lib/avito/feedXml'

export const dynamic = 'force-dynamic'

// Файл автозагрузки для кабинета GLASMEN. Авито забирает его по ссылке по расписанию и сам
// публикует и продлевает объявления: ни кнопок в кабинете, ни включённого компьютера владельца.
//
// Без логина: ссылку открывает робот Авито, который не умеет входить. Секрета в адресе нет
// намеренно — внутри только тексты и цены наших же объявлений, они и так видны на Авито.
//
// Объявления, которых в файле нет, Авито уносит в архив. Поэтому пустой ответ — не вариант:
// buildFeed на пустом наборе бросает ошибку, и маршрут отвечает 500, а не пустым файлом.

export async function GET() {
  const byNum = new Map(LISTING_CARDS.map(c => [c.num, c]))
  const ads: FeedAd[] = []

  for (const entry of FEED_ENTRIES) {
    const card = byNum.get(entry.num)
    if (!card) throw new Error(`объявления №${entry.num} нет в LISTINGS.md`)
    const params = CATEGORY_PARAMS[entry.rubric]
    if (!params) throw new Error(`поля категории «${entry.rubric}» не сняты с документации Авито`)
    if (card.rubric !== entry.rubric) {
      // Рубрику поменяли в разметке, а поля категории остались прежними: публиковать с
      // чужим набором полей нельзя — Авито отклонит объявление.
      throw new Error(`№${entry.num}: рубрика в LISTINGS.md «${card.rubric}», в фиде «${entry.rubric}»`)
    }
    ads.push({
      id: `glasmen-${entry.num}`,
      avitoId: entry.avitoId,
      title: card.title,
      description: card.description,
      address: GLASMEN_ADDRESS,
      price: card.price,
      images: photoUrls(entry),
      params,
      promo: PROMO,
      listingFee: entry.listingFee,
    })
  }

  return new NextResponse(buildFeed(ads), {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}
