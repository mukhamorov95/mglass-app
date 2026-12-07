-- CRM Р4а: сделка, заведённая в приложении (system_of_record = 'app'), живёт в воронке
-- рядом со сделками amo: этап руками (как привыкли менеджеры), теги источника, бюджет.
-- Сделки amo здесь не меняются — amo только читается.

alter table public.deals
  add column if not exists title text,
  add column if not exists stage text,
  add column if not exists stage_changed_at timestamptz,
  add column if not exists price numeric(12,2),
  add column if not exists product text,
  add column if not exists tags text[] not null default '{}',
  add column if not exists won_at timestamptz;

create index if not exists deals_sor_stage_idx on public.deals (system_of_record, stage) where archived_at is null;

-- История этапов: из неё РОП считает, сколько сделка стоит на этапе и где теряются.
create table if not exists public.deal_stage_events (
  id bigint generated always as identity primary key,
  deal_id bigint not null references public.deals(id) on delete cascade,
  from_stage text,
  to_stage text not null,
  by_user uuid,
  by_name text,
  at timestamptz not null default now()
);
create index if not exists deal_stage_events_deal_idx on public.deal_stage_events (deal_id, at);

alter table public.deal_stage_events enable row level security;

-- Читает тот, кто видит саму сделку (та же логика, что deals_select); пишет только сервер.
drop policy if exists deal_stage_events_select on public.deal_stage_events;
create policy deal_stage_events_select on public.deal_stage_events for select to authenticated
  using (exists (select 1 from public.deals d where d.id = deal_id));

revoke all on public.deal_stage_events from anon;
revoke insert, update, delete on public.deal_stage_events from authenticated;
grant select on public.deal_stage_events to authenticated;
