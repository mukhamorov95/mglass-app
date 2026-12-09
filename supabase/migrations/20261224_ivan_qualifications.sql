-- Квалификация новых обращений Иваном в тени (решение владельца 09.12.2026).
-- Одна строка на клиента «Входящих»: что Иван понял из переписки и какой ответ
-- написал бы. Клиенту не уходит ничего — это только чтение для менеджера.
create table if not exists public.ivan_qualifications (
  contact_id      bigint primary key references public.contacts(id) on delete cascade,
  based_on_at     timestamptz not null,
  messages_used   int not null default 0,
  product         text,
  sizes           text,
  city            text,
  phone           text,
  flags           jsonb not null default '{}'::jsonb,
  heat            text check (heat in ('cold', 'warm', 'hot')),
  readiness       int,
  core_done       int,
  core_total      int,
  reason          text,
  missing         text[] not null default '{}',
  draft           text,
  needs_human     boolean not null default false,
  disqualified    boolean not null default false,
  model_score     int,
  score_reason    text,
  updated_at      timestamptz not null default now()
);

alter table public.ivan_qualifications enable row level security;
-- Читает и пишет только сервер (service role): экран «Входящих» ходит через API с проверкой роли.
revoke all on public.ivan_qualifications from anon, authenticated;
