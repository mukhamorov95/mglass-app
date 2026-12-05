## Текущая задача
Цех: наклейки и очередь на резку — сделано, смержено (#1200).

## Что сделано (эта сессия)
- Этапы по листам «20 из 39» → `production_piece_marks`, `lib/production/pieceMarks.ts`, `/api/production/piece-mark` (#1198)
- Заявка на закалку в бланке подрядчика + минимум 0,25 м² в себестоимости → `lib/production/temperVedomost.ts`, `xlsxCells.ts`, `/api/production/tempering/[id]/vedomost` (#1199)
- Пик листов сканером в лист на закалку → action `scan` в `/api/production/tempering` (#1199)
- Наклейка: размер крупно + похожие позиции + перепечатка после закалки + «№ N на резку» → `components/production/DetailLabel.tsx`, `lib/production/labelSimilar.ts`, `lib/production/cuttingQueue.ts` (#1200)

## Следующий шаг
Приёмка из печи по листам: сейчас возврат и бой вводятся количеством, можно свести к «пикнул вернувшееся, остальное бой» — `app/production-app/tempering/[id]/page.tsx`.

## Контекст
Маршрут и грабли — `docs/production/PIECE_STAGES_ROUTE.md` (Л1–Л11).

## Открытые вопросы
- Кто ведёт серию номеров заявки на закалку.
- Л5: частичная отгрузка против счёта и акта сверки.
- Имена сотрудников в уже закоммиченных `docs/` — вычищать или нет (репозиторий публичный).
