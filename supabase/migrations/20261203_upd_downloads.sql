-- Журнал скачиваний УПД (У4 docs/b2b/UPD_FLOW_ROUTE.md, владелец 03.12.2026).
--
-- Отдельная таблица, а не колонка downloaded_at в upd_registry: один документ скачивают
-- несколько раз и с разных сторон — клиент, его бухгалтер, наш менеджер, — и каждое взятие
-- надо назвать отдельно. Колонка хранила бы только последнее и стирала остальные.
--
-- Запись делает сервер на ВЫДАЧЕ документа, а не браузер по клику: клик — намерение,
-- выдача — факт.

create table if not exists public.upd_downloads (
  id            bigserial primary key,
  upd_id        bigint not null references public.upd_registry(id) on delete cascade,
  b2b_order_id  bigint not null,
  -- Сторона: 'client' — кабинет заказчика, 'us' — наши (менеджер, бухгалтерия, владелец).
  side          text not null check (side in ('client', 'us')),
  -- Что именно случилось: документ открыт, скачан PDF, отправлен на печать.
  kind          text not null check (kind in ('open', 'pdf', 'print')),
  user_id       uuid,
  user_name     text,
  at            timestamptz not null default now()
);

create index if not exists upd_downloads_upd_at_idx on public.upd_downloads (upd_id, at desc);
create index if not exists upd_downloads_order_idx on public.upd_downloads (b2b_order_id);
create index if not exists upd_downloads_side_at_idx on public.upd_downloads (side, at desc);

-- Пишут и читают только серверные маршруты сервис-ключом: журнал доступа не должен быть
-- доступен тому, за кем он ведётся. RLS включён без политик — для anon и клиента таблицы
-- как будто нет.
alter table public.upd_downloads enable row level security;

comment on table public.upd_downloads is
  'Кто и когда брал выданный УПД: сторона (клиент/мы), вид (открыт/PDF/печать). У4 docs/b2b/UPD_FLOW_ROUTE.md';
