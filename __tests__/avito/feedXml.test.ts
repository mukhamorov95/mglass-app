import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { buildFeed, validateAd, type FeedAd } from '@/lib/avito/feedXml'
import { parseListings } from '@/lib/avito/listingsSource'
import { LISTING_CARDS } from '@/lib/avito/listings.generated'
import { CATEGORY_PARAMS, FEED_ENTRIES, PROMO, photoUrls } from '@/lib/avito/feedCategories'

const ad = (over: Partial<FeedAd> = {}): FeedAd => ({
  id: 'glasmen-1',
  title: 'Зеркало на заказ по вашим размерам',
  description: 'Режем зеркало по вашим размерам.',
  address: 'Московская обл., Мытищи',
  price: 1500,
  images: ['https://app.mglass.pro/avito/zerkalo-01.jpg'],
  params: { Category: 'Мебель и интерьер', GoodsSubType: 'Зеркала' },
  ...over,
})

describe('файл фида', () => {
  it('корень описан так, как требует Авито', () => {
    const xml = buildFeed([ad()])
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>')
    expect(xml).toContain('<Ads formatVersion="3" target="Avito.ru">')
    expect(xml.trimEnd().endsWith('</Ads>')).toBe(true)
  })

  it('поля категории попадают в объявление своими тегами', () => {
    const xml = buildFeed([ad()])
    expect(xml).toContain('<Category>Мебель и интерьер</Category>')
    expect(xml).toContain('<GoodsSubType>Зеркала</GoodsSubType>')
  })

  it('фото — вложенные Image с атрибутом url', () => {
    const xml = buildFeed([ad({ images: ['https://a/1.jpg', 'https://a/2.jpg'] })])
    expect(xml).toContain('<Image url="https://a/1.jpg" />')
    expect(xml).toContain('<Image url="https://a/2.jpg" />')
  })

  it('фотографий берём не больше десяти — остальные Авито всё равно игнорирует', () => {
    const many = Array.from({ length: 14 }, (_, i) => `https://a/${i}.jpg`)
    const xml = buildFeed([ad({ images: many })])
    expect((xml.match(/<Image /g) ?? [])).toHaveLength(10)
  })

  it('AvitoId пишется только у уже размещённого объявления', () => {
    expect(buildFeed([ad()])).not.toContain('<AvitoId>')
    expect(buildFeed([ad({ avitoId: 8308282933 })])).toContain('<AvitoId>8308282933</AvitoId>')
  })

  it('у услуг цены может не быть — тег тогда не пишем, а не ставим ноль', () => {
    const xml = buildFeed([ad({ price: null })])
    expect(xml).not.toContain('<Price>')
  })

  it('спецсимволы в тексте экранируются, CDATA не используем', () => {
    const xml = buildFeed([ad({ description: 'Стекло 4 мм & зеркало <по размеру>' })])
    expect(xml).toContain('Стекло 4 мм &amp; зеркало &lt;по размеру&gt;')
    expect(xml).not.toContain('CDATA')
  })

  it('перенос строки в описании сохраняется как есть', () => {
    const xml = buildFeed([ad({ description: 'Первая строка\n\nВторая строка' })])
    expect(xml).toContain('Первая строка\n\nВторая строка')
  })
})

describe('что фид отказывается отдавать', () => {
  it('пустой набор — ошибка: такой файл снял бы все объявления с публикации', () => {
    expect(() => buildFeed([])).toThrow(/снял бы все объявления/)
  })

  it('повторяющийся Id — ошибка: Авито заблокирует оба объявления как дубль', () => {
    expect(() => buildFeed([ad(), ad()])).toThrow(/Id повторяется/)
  })

  it('объявление без фото не отдаём', () => {
    expect(() => buildFeed([ad({ images: [] })])).toThrow(/фотограф/)
  })

  it('ссылка на фото не по http — ошибка', () => {
    expect(validateAd(ad({ images: ['/avito/zerkalo-01.jpg'] }))).toContain('ссылка на фото не http(s): /avito/zerkalo-01.jpg')
  })

  it('заголовок длиннее 100 знаков не проходит', () => {
    expect(validateAd(ad({ title: 'я'.repeat(101) }))).toContain('Title длиннее 100 знаков')
  })

  it('без Category не проходит', () => {
    expect(validateAd(ad({ params: {} }))).toContain('нет Category')
  })
})

describe('набор объявлений фида', () => {
  it('сгенерированный модуль совпадает с LISTINGS.md', () => {
    expect(LISTING_CARDS).toEqual(parseListings(readFileSync('docs/avito-b2b/LISTINGS.md', 'utf8')))
  })

  it('у каждого объявления фида есть текст и снятые поля категории', () => {
    const byNum = new Map(LISTING_CARDS.map(c => [c.num, c]))
    for (const entry of FEED_ENTRIES) {
      const card = byNum.get(entry.num)
      expect(card, `№${entry.num} нет в LISTINGS.md`).toBeTruthy()
      expect(card!.rubric, `№${entry.num}: рубрика разошлась`).toBe(entry.rubric)
      expect(CATEGORY_PARAMS[entry.rubric], `поля «${entry.rubric}» не сняты`).toBeTruthy()
      expect(entry.photos.length, `№${entry.num} без фото`).toBeGreaterThan(0)
    }
  })

  it('настоящий набор собирается в валидный файл', () => {
    const byNum = new Map(LISTING_CARDS.map(c => [c.num, c]))
    const ads = FEED_ENTRIES.map(e => {
      const card = byNum.get(e.num)!
      return {
        id: `glasmen-${e.num}`,
        title: card.title,
        description: card.description,
        address: 'Московская обл., Мытищи, 1-й Силикатный пер., 12Б/1',
        price: card.price,
        images: photoUrls(e),
        params: CATEGORY_PARAMS[e.rubric],
      }
    })
    const xml = buildFeed(ads)
    expect(xml).toContain('<Ad>')
    expect(xml).toContain('https://app.mglass.pro/avito/')
  })
})

describe('обещания в текстах объявлений', () => {
  it('отверстия и вырезы не названы входящими в цену — с 25.11 они считаются отдельно', () => {
    // Текст объявления — публичное обещание. Фраза «отверстия … — в цене» переехала из
    // объявления, написанного до 25.11, и обещала клиенту то, чего расчёт не даёт.
    const claim = /(отверсти|вырез|сверл)[^.\n]*(—|-)\s*в цене|в цену[^.]*(отверсти|вырез)/i
    const offenders = LISTING_CARDS.filter(c => claim.test(c.description)).map(c => c.num)
    expect(offenders).toEqual([])
  })
})

describe('цена целевого действия', () => {
  it('ручной режим пишется двумя тегами', () => {
    const xml = buildFeed([ad({ promo: { mode: 'Manual', options: 'Москва|8|100' } })])
    expect(xml).toContain('<Promo>Manual</Promo>')
    expect(xml).toContain('<PromoManualOptions>Москва|8|100</PromoManualOptions>')
  })

  it('автоматический режим пишет свой тег', () => {
    const xml = buildFeed([ad({ promo: { mode: 'Auto_7', options: '|1000' } })])
    expect(xml).toContain('<PromoAutoOptions>|1000</PromoAutoOptions>')
  })

  it('без ставки теги не появляются — минимальная цена и низ выдачи', () => {
    expect(buildFeed([ad()])).not.toContain('<Promo>')
  })

  it('лимит на день меньше цены — ошибка: такой лимит Авито не применит', () => {
    expect(validateAd(ad({ promo: { mode: 'Manual', options: '|100|50' } })))
      .toContain('лимит на день (50) должен быть больше цены (100)')
  })

  it('без лимита не пропускаем: иначе спишется весь аванс', () => {
    expect(validateAd(ad({ promo: { mode: 'Manual', options: '|8' } })).join(' '))
      .toMatch(/Регион\|Цена\|Лимит/)
  })

  it('дробная цена не проходит — Авито берёт только целые', () => {
    expect(validateAd(ad({ promo: { mode: 'Manual', options: 'Москва|8.5|100' } })))
      .toContain('цена целевого действия не целое число')
  })

  it('ставка фида задана с лимитом', () => {
    expect(validateAd(ad({ promo: PROMO }))).toEqual([])
  })

  it('пустой регион не проходит проверку', () => {
    expect(validateAd(ad({ promo: { mode: 'Manual', options: '|8|100' } })).join(' '))
      .toContain('без региона')
  })

  it('регион в ставке заполнен — пустой Авито отклоняет ошибкой 1706', () => {
    // Отчёт автозагрузки 648443568 от 08.12.2026: «|8|100» без региона — «Не до конца
    // заполнен параметр PromoManualOption», ставка не работала.
    expect(PROMO.options.split('|')[0]).not.toBe('')
  })
})

describe('способ размещения', () => {
  it('Single пишется отдельным тегом, без него тега нет', () => {
    expect(buildFeed([ad({ listingFee: 'Single' })])).toContain('<ListingFee>Single</ListingFee>')
    expect(buildFeed([ad({})])).not.toContain('<ListingFee>')
  })

  it('разовое размещение стоит только у «Резки» — это трата с кошелька за каждое размещение', () => {
    // Решение владельца 09.12 «да, разовым» дано про объявление №2. У остальных Single
    // не ставится без отдельного «да»: кошелёк тратится на каждое размещение.
    const withFee = FEED_ENTRIES.filter(e => e.listingFee).map(e => e.num)
    expect(withFee).toEqual(['2'])
  })
})

describe('снятые категории', () => {
  it('у полок стоит «Под заказ» — иначе Авито требует размеры', () => {
    for (const key of ['Мебель и интерьер → Шкафы, комоды и стеллажи']) {
      const p = CATEGORY_PARAMS[key]
      expect(p, key).toBeTruthy()
      expect(p.Availability, key).toBe('Под заказ')
      // Общий обязательный набор этих шаблонов: без любого из них объявление отклонят.
      for (const field of ['Category', 'GoodsType', 'GoodsSubType', 'AdType', 'Condition', 'CountryExpedition']) {
        expect(p[field], `${key}: ${field}`).toBeTruthy()
      }
    }
  })

  it('рубрики сетки и снятые категории не разъезжаются', () => {
    for (const entry of FEED_ENTRIES) expect(CATEGORY_PARAMS[entry.rubric], entry.rubric).toBeTruthy()
  })

  it('изделий, которых мы не делаем, в справочнике нет — только детали', () => {
    // Решение владельца 08.12: B2B — это детали (стекло и зеркало по размеру заказчика),
    // а не готовые изделия. Подрубрика «Столы» утверждала бы, что мы продаём стол,
    // «Витрины» — что мы делаем витрину и даём на неё гарантию.
    for (const key of Object.keys(CATEGORY_PARAMS)) {
      expect(key).not.toContain('Столы')
      expect(key).not.toContain('Витрин')
    }
    for (const p of Object.values(CATEGORY_PARAMS)) {
      expect(Object.keys(p).some(k => k.startsWith('Warranty'))).toBe(false)
    }
  })
})
