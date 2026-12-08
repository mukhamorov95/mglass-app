-- Ежедневные цифры маркетинга для утреннего разбора: визиты сайтов из Метрики,
-- входы с поиска по страницам и заявки по каналам из amo (агрегат, не копия сделок).
-- Пишет крон /api/cron/marketing-daily-stats, окно 14 дней перезаписывается каждый раз.
create table if not exists public.marketing_daily_stats (
  date date not null,
  kind text not null check (kind in ('site', 'page', 'channel')),
  key text not null,
  metrics jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (date, kind, key)
);
comment on table public.marketing_daily_stats is 'Утренний маркетинг-разбор: site — визиты сайта по источникам (Метрика); page — входы с поиска на страницу (ключ «slug|путь»); channel — заявки amo по каналу, созданные в этот день, со статусом на момент снимка';
alter table public.marketing_daily_stats enable row level security;
