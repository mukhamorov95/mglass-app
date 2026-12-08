-- Замороженные «точки» сквозной аналитики: цепочка сайта (расход → визиты → обращения → заявки → итог)
-- за окно на момент снимка. Точка 0 сайта зеркал — 08.11–07.12.2026, до первого показа Директа.
-- Ежедневная таблица перезаписывает окно и статусы заявок, поэтому «как было» хранится здесь.
-- Читает и пишет только сервер (service-role после проверки роли маркетинга): политик нет намеренно.
create table if not exists public.marketing_snapshots (
  id bigint generated always as identity primary key,
  site text not null,
  label text not null,
  taken_at timestamptz not null default now(),
  window_from date not null,
  window_to date not null,
  metrics jsonb not null,
  notes jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  check (window_from <= window_to)
);
create index if not exists marketing_snapshots_site_taken on public.marketing_snapshots (site, taken_at);
comment on table public.marketing_snapshots is 'Сквозная аналитика: замороженные точки цепочки сайта (metrics — как считает lib/marketing/funnel.ts; notes — поиск из Вебмастера/GSC, вписанный руками, с источником)';
alter table public.marketing_snapshots enable row level security;
revoke all on public.marketing_snapshots from anon, authenticated;
