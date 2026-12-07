-- Э1 розничной CRM (концепция 07.12.2026, маршрут docs/B2C_CRM_ROUTE.md, С2):
-- одна модель клиента и одна лента событий на все каналы.
--
--   contacts          — клиент; закреплённый менеджер и сегмент (B2C / B2B не смешиваем).
--   contact_channels  — как до клиента достучаться: телефон, WhatsApp, Telegram, MAX,
--                       Авито, почта. unique(kind, value): по нему склеиваем автоматически,
--                       только при точном совпадении канала.
--   activities        — лента: сообщения, звонки, заметки, этапы… Пара (source, external_id)
--                       уникальна, поэтому повторный разбор того же пакета ничего не дублирует.
--   crm_projector_state — докуда разобран каждый источник (крон /api/cron/crm-project).
--
-- Таблицы только добавляются; существующие не меняются, кроме трёх новых колонок deals.
-- Телефоны и переписка клиентов: читают только серверные маршруты под service-role
-- (как inbound_events и pbx_calls), права ролей входа сняты целиком. Экран откроет их
-- через проверку доступа к сделке на сервере.

create table if not exists public.contacts (
  id               bigserial primary key,
  name             text,
  segment          text not null default 'b2c' check (segment in ('b2c', 'b2b')),
  owner_user_id    uuid references public.users(id) on delete set null,
  amo_contact_id   bigint unique,
  note             text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  last_activity_at timestamptz
);

create index if not exists contacts_last_activity_idx on public.contacts (last_activity_at desc nulls last);
create index if not exists contacts_owner_idx on public.contacts (owner_user_id);

create table if not exists public.contact_channels (
  id         bigserial primary key,
  contact_id bigint not null references public.contacts(id) on delete cascade,
  kind       text not null check (kind in ('phone', 'whatsapp', 'telegram', 'max', 'avito', 'email')),
  -- Нормализовано: телефон и WhatsApp — последние 10 цифр (lib/b2c/phoneKey.ts),
  -- Telegram и MAX — id чата Wazzup, Авито — id чата, почта — в нижнем регистре.
  value      text not null,
  label      text,
  created_at timestamptz not null default now(),
  unique (kind, value)
);

create index if not exists contact_channels_contact_idx on public.contact_channels (contact_id);

create table if not exists public.activities (
  id             bigserial primary key,
  contact_id     bigint references public.contacts(id) on delete cascade,
  deal_id        bigint references public.deals(id) on delete set null,
  kind           text not null check (kind in ('message', 'call', 'note', 'stage', 'task', 'file', 'payment', 'doc', 'system')),
  channel        text,
  direction      text check (direction in ('in', 'out')),
  author_kind    text check (author_kind in ('client', 'manager', 'bot', 'auto', 'system')),
  author_name    text,
  author_user_id uuid references public.users(id) on delete set null,
  text           text,
  attachments    jsonb,
  meta           jsonb,
  source         text not null,
  external_id    text not null,
  occurred_at    timestamptz not null,
  created_at     timestamptz not null default now(),
  unique (source, external_id)
);

create index if not exists activities_contact_idx on public.activities (contact_id, occurred_at desc);
create index if not exists activities_deal_idx on public.activities (deal_id, occurred_at desc) where deal_id is not null;
create index if not exists activities_occurred_idx on public.activities (occurred_at desc);

create table if not exists public.crm_projector_state (
  source       text primary key,
  cursor_at    timestamptz,
  locked_until timestamptz not null default 'epoch',
  updated_at   timestamptz not null default now()
);

-- Последнее событие клиента — для сортировки «Входящих» без подсчёта по всей ленте.
create or replace function public.activities_touch_contact() returns trigger
language plpgsql as $$
begin
  if new.contact_id is not null then
    update public.contacts
       set last_activity_at = greatest(coalesce(last_activity_at, new.occurred_at), new.occurred_at)
     where id = new.contact_id;
  end if;
  return new;
end $$;

drop trigger if exists activities_touch_contact on public.activities;
create trigger activities_touch_contact after insert on public.activities
  for each row execute function public.activities_touch_contact();

-- Сделка знает своего клиента, сегмент и где её ведут. system_of_record = 'amo':
-- сделку ведут в amoCRM, в приложении она только для чтения — двойного учёта нет.
-- 'app' — пилот: сделку ведут в приложении.
alter table public.deals
  add column if not exists contact_id       bigint references public.contacts(id) on delete set null,
  add column if not exists segment          text not null default 'b2c',
  add column if not exists system_of_record text not null default 'amo';

do $$ begin
  alter table public.deals add constraint deals_segment_check check (segment in ('b2c', 'b2b'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.deals add constraint deals_system_of_record_check check (system_of_record in ('amo', 'app'));
exception when duplicate_object then null; end $$;

create index if not exists deals_contact_idx on public.deals (contact_id);

alter table public.contacts            enable row level security;
alter table public.contact_channels    enable row level security;
alter table public.activities          enable row level security;
alter table public.crm_projector_state enable row level security;
revoke all on public.contacts, public.contact_channels, public.activities, public.crm_projector_state from anon, authenticated;
revoke all on sequence public.contacts_id_seq, public.contact_channels_id_seq, public.activities_id_seq from anon, authenticated;
