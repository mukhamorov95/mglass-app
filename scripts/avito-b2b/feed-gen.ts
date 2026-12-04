// Запуск из корня mglass-app: npx tsx --tsconfig tsconfig.json scripts/avito-b2b/feed-gen.ts
//
// Переносит карточки объявлений из docs/avito-b2b/LISTINGS.md в модуль, который видит сборка.
// Маршрут фида не читает markdown с диска: в serverless-сборке Vercel каталога docs нет, и
// фид отдавал бы пустой файл — а пустой файл снимает с публикации все объявления разом.
//
// Расхождение модуля с разметкой ловит тест __tests__/avito/feedXml.test.ts.
import { readFileSync, writeFileSync } from 'fs'
import { parseListings } from '@/lib/avito/listingsSource'

const SRC = 'docs/avito-b2b/LISTINGS.md'
const OUT = 'lib/avito/listings.generated.ts'

const cards = parseListings(readFileSync(SRC, 'utf8'))
const body = `// Сгенерировано: npx tsx --tsconfig tsconfig.json scripts/avito-b2b/feed-gen.ts
// Источник — ${SRC}. Руками не править: правка уйдёт при следующей генерации.
import type { ListingCard } from './listingsSource'

export const LISTING_CARDS: ListingCard[] = ${JSON.stringify(cards, null, 2)}
`
writeFileSync(OUT, body)
console.log(`${OUT}: ${cards.length} объявлений из ${SRC}`)
