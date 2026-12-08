-- Точка отсчёта CRM (08.12, решение владельца): данные amo не тянем при каждом входе — храним снимок
-- у себя и читаем его. Обновляет только владелец по кнопке; при переезде с amo — синхронизация.
-- Читает и пишет только сервер (service-role), поэтому RLS включён без политик.
create table if not exists public.crm_snapshots (
  key text primary key,
  data jsonb not null,
  taken_at timestamptz not null default now()
);
alter table public.crm_snapshots enable row level security;
