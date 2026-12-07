-- Напоминания по клиенту, у которого нет сделки в приложении (клиент ведётся в amo).
-- Пишет только сервер (service-role) после проверки доступа к клиенту; amo не трогаем.
create table if not exists public.contact_reminders (
  id bigserial primary key,
  contact_id bigint not null references public.contacts(id) on delete cascade,
  title text not null,
  due_at timestamptz not null,
  assignee uuid references public.users(id),
  assignee_name text,
  done_at timestamptz,
  done_by uuid references public.users(id),
  created_by uuid references public.users(id),
  created_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists contact_reminders_contact_idx on public.contact_reminders (contact_id);
create index if not exists contact_reminders_open_due_idx on public.contact_reminders (due_at) where done_at is null;

alter table public.contact_reminders enable row level security;
revoke all on public.contact_reminders from anon, authenticated;
