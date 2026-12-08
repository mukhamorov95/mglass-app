-- Снимок amoCRM для CRM приложения: «точка отсчёта» вместо загрузки из amo на каждом входе.
-- kind = 'pipeline' (сделки воронки «Продажи», этапы, причины отказа) | 'agenda' (открытые задачи amo).
-- Обновляется только вручную (владелец/РОП, «Обновить из amo») или один раз, если снимка нет.
-- Полную синхронизацию с amo сделаем при переезде. Читает и пишет только сервер (service-role).

create table if not exists public.crm_amo_snapshots (
  kind       text primary key check (kind in ('pipeline', 'agenda')),
  data       jsonb not null,
  taken_at   timestamptz not null default now(),
  taken_by   uuid
);

alter table public.crm_amo_snapshots enable row level security;
revoke all on public.crm_amo_snapshots from anon, authenticated;
