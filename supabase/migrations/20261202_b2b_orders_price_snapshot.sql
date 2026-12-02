-- Д1 маршрута docs/intake/INTAKE_ROUTE.md: снимок цен просчёта.
--
-- В заказе лежат готовые числа (pricePerM2, costMaterial, saleIncVat), но не ставки,
-- по которым они получены. После применения нового прайса старый просчёт нельзя ни
-- пересчитать, ни объяснить. Колонка хранит ТОЛЬКО использованное этим просчётом:
-- материалы его позиций, услуги его позиций, фацет и отверстия нужных размеров,
-- ставки B2B и НДС. Структура — lib/b2b/priceSnapshot.ts, поле v = версия формата.
--
-- Колонка необязательная: у заказов до этой правки снимка нет, и это честно читается
-- как «неизвестно», а не как пустой справочник.

alter table public.b2b_orders
  add column if not exists price_snapshot jsonb;

comment on column public.b2b_orders.price_snapshot is
  'Снимок ставок и строк справочника, по которым посчитан этот просчёт (lib/b2b/priceSnapshot.ts). NULL — просчёт сохранён до введения снимка.';

-- Поиск просчётов без снимка — чтобы было видно, сколько истории не объяснимо.
create index if not exists b2b_orders_no_price_snapshot_idx
  on public.b2b_orders (created_at desc)
  where price_snapshot is null;
