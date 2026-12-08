import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { parseListings, parsePrice, unwrap } from '@/lib/avito/listingsSource'

const MD = `# Объявления

## Общий хвост описания

\`\`\`
Производство в Мытищах: режем и полируем
кромку на своём оборудовании.
\`\`\`

## Сетка — 2 объявления

| № | Категория | Заголовок | Цена в поле |
|---|---|---|---|
| 2 | Услуги → Обработка материалов | Резка стекла и зеркал | от 630 ₽ |
| 1 | Мебель и интерьер → Зеркала | Зеркало на заказ | 1 500 ₽ |

### 1. Зеркало на заказ

\`\`\`
Режем зеркало точно по вашим размерам
и полируем кромку.
\`\`\`
+ общий хвост.

### 2. Резка стекла и зеркал

\`\`\`
Режем стекло по вашему чертежу.
\`\`\`
`

describe('склейка переносов', () => {
  it('строка со строчной буквы продолжает предыдущую, с заглавной — нет', () => {
    expect(unwrap('Режем зеркало\nи полируем кромку.\nПример: 600×800.')).toBe(
      'Режем зеркало и полируем кромку.\nПример: 600×800.')
  })

  it('строка со скобки продолжает предыдущую', () => {
    expect(unwrap('Закалка\n(у партнёра)')).toBe('Закалка (у партнёра)')
  })

  it('цифра начинает новую строку — это пункт списка, а не продолжение', () => {
    expect(unwrap('Цены:\n4 мм — 1 800 ₽')).toBe('Цены:\n4 мм — 1 800 ₽')
  })
})

describe('цена из ячейки сетки', () => {
  it('берёт число, игнорируя «от» и пробелы внутри числа', () => {
    expect(parsePrice('от 630 ₽')).toBe(630)
    expect(parsePrice('1 500 ₽')).toBe(1500)
    expect(parsePrice('2 976 ₽')).toBe(2976)
  })
  it('ячейка без числа — null, а не ноль: ноль Авито понял бы как «бесплатно»', () => {
    expect(parsePrice('по запросу')).toBeNull()
  })
})

describe('разбор разметки', () => {
  it('карточки собираются в порядке сетки, с хвостом в описании', () => {
    const cards = parseListings(MD)
    expect(cards.map(c => c.num)).toEqual(['2', '1'])
    expect(cards[0].title).toBe('Резка стекла и зеркал')
    expect(cards[0].rubric).toBe('Услуги → Обработка материалов')
    expect(cards[0].price).toBe(630)
    expect(cards[0].description).toContain('Режем стекло по вашему чертежу.')
    expect(cards[0].description).toContain('Производство в Мытищах: режем и полируем кромку на своём оборудовании.')
  })

  it('строка сетки без текста — ошибка, а не объявление без описания', () => {
    const broken = MD.replace(/### 2\. Резка стекла и зеркал\n\n```\n[\s\S]*?```/, '')
    expect(() => parseListings(broken)).toThrow(/№2/)
  })

  it('разметка без хвоста — ошибка', () => {
    expect(() => parseListings(MD.replace('## Общий хвост описания', '## Хвост'))).toThrow(/хвост/i)
  })
})

describe('настоящий LISTINGS.md', () => {
  const cards = parseListings(readFileSync('docs/avito-b2b/LISTINGS.md', 'utf8'))

  it('разбирается целиком — все 14 объявлений сетки, номера двузначные тоже', () => {
    expect(cards.map(c => c.num).sort()).toEqual(['0', '1', '11', '12', '13', '14', '2', '3', '4', '5', '6', '7', '8', '9'])
  })

  it('у каждого объявления есть заголовок в пределах 50 знаков и цена', () => {
    for (const c of cards) {
      expect(c.title.length, `№${c.num} «${c.title}»`).toBeLessThanOrEqual(50)
      expect(c.price, `№${c.num}`).toBeGreaterThan(0)
    }
  })

  it('описание не пустое и короче лимита Авито', () => {
    for (const c of cards) {
      expect(c.description.length, `№${c.num}`).toBeGreaterThan(200)
      expect(c.description.length, `№${c.num}`).toBeLessThan(7500)
    }
  })
})
