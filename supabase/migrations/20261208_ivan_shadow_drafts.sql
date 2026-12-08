-- Теневой режим Ивана (решение владельца 08.12.2026): Иван пишет черновики ответов
-- на реальные сообщения Авито, клиенту не отправляет. Владелец оценивает на /ai/ivan-shadow.
create table if not exists public.ivan_shadow_drafts (
  id            bigint generated always as identity primary key,
  lead_id       bigint not null references public.crm_leads(id) on delete cascade,
  client_text   text not null,
  draft         text not null,
  manager_reply text,
  price_low     integer,
  price_high    integer,
  needs_human   boolean not null default false,
  flags         jsonb not null default '{}'::jsonb,
  verdict       text check (verdict in ('as_is', 'with_edit', 'no')),
  verdict_note  text,
  verdict_by    text,
  verdict_at    timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists ivan_shadow_drafts_lead_idx on public.ivan_shadow_drafts (lead_id, id desc);
create index if not exists ivan_shadow_drafts_open_idx on public.ivan_shadow_drafts (id desc) where verdict is null;
-- Только сервер (service role): переписки клиентов.
alter table public.ivan_shadow_drafts enable row level security;

insert into public.ai_settings (key, value, updated_at)
values ('ivan_shadow', 'true', now())
on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
