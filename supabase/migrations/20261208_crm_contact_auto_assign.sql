-- Автораспределение новых клиентов «Входящих» между продавцами (решение владельца 08.12: «новых
-- клиентов ты должен сам распределять»). Крон crm-assign закрепляет клиента без ответственного,
-- которого нет в amo, за продавцом на смене по правилу lib/leadDistribution/rules.ts decide().
--   owner_source 'auto' — закрепил распределитель; amo-крон заменит его ответственным из amo,
--   ручное закрепление ('app') — тоже.
--   contact_assignments — журнал: кому, по какому правилу и почему. В ленту клиента не пишем:
--   системная строка стала бы «последним сообщением» во «Входящих».

alter table public.contacts drop constraint if exists contacts_owner_source_check;
alter table public.contacts add constraint contacts_owner_source_check check (owner_source in ('amo', 'app', 'auto'));

create table if not exists public.contact_assignments (
  id            bigserial primary key,
  contact_id    bigint not null references public.contacts(id) on delete cascade,
  owner_user_id uuid not null references public.users(id),
  rule          text not null,
  reason        text,
  assigned_at   timestamptz not null default now()
);
create index if not exists contact_assignments_at_idx on public.contact_assignments (assigned_at desc);

-- Только сервер (service role): политик нет намеренно, anon/authenticated читать не могут.
alter table public.contact_assignments enable row level security;
revoke all on public.contact_assignments from anon, authenticated;
