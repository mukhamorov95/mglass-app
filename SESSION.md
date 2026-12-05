## Текущая задача
Цех: приёмка из печи по листам и ворота перед упаковкой — готово, в PR.

## Что сделано (эта сессия)
- Этапы по листам «20 из 39» → `production_piece_marks`, `lib/production/pieceMarks.ts`, `/api/production/piece-mark` (#1198)
- Заявка на закалку в бланке подрядчика + минимум 0,25 м² в себестоимости → `lib/production/temperVedomost.ts`, `xlsxCells.ts`, `/api/production/tempering/[id]/vedomost` (#1199)
- Пик листов сканером в лист на закалку → action `scan` в `/api/production/tempering` (#1199)
- Наклейка: размер крупно + похожие позиции + перепечатка после закалки + «№ N на резку» → `components/production/DetailLabel.tsx`, `lib/production/labelSimilar.ts`, `lib/production/cuttingQueue.ts` (#1200)
- Приёмка из печи по листам («+1 принят» / «+1 бой» / «Остальное — бой») + ворота «в печи — не упаковать» → `lib/production/temperReceive.ts`, `lib/production/temperAwayRead.ts`, регламент в `/production-app/guide`

## Следующий шаг
Л6: бой по листам (сейчас бой отправляет в переделку всю позицию) и Л7 — статистика по листам за день/неделю.

## Контекст
Маршрут и грабли — `docs/production/PIECE_STAGES_ROUTE.md` (Л1–Л11).

## Открытые вопросы
- Кто ведёт серию номеров заявки на закалку.
- Л5: частичная отгрузка против счёта и акта сверки.
- Имена сотрудников в уже закоммиченных `docs/` — вычищать или нет (репозиторий публичный).
