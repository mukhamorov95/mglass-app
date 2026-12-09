-- «Мой 3D-проект»: собранная на сайте душевая по ссылке без входа (задание SITE_CONFIGURATOR_TASK, этап 4).
-- Доступ только через сервер по токену: RLS включён, политик нет — anon и authenticated ничего не видят.
create table if not exists public.configurator_projects (
  id             bigserial primary key,
  token          text not null unique,
  config         jsonb not null,
  price_product  integer,
  price_turnkey  integer,
  source         text,
  created_at     timestamptz not null default now(),
  opened_at      timestamptz
);
alter table public.configurator_projects enable row level security;
revoke all on public.configurator_projects from anon, authenticated;
