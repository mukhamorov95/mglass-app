-- CRM уровень 10, шаг 10.1: задачи сделки и «Следующий шаг».
-- Правило зрелых CRM: у открытой сделки всегда есть следующее дело с датой.
-- Ближайшая невыполненная задача и есть «следующий шаг» сделки.

create table if not exists public.deal_tasks (
  id bigint generated always as identity primary key,
  deal_id bigint not null references public.deals(id) on delete cascade,
  title text not null,
  kind text not null default 'call' check (kind in ('call', 'message', 'measure', 'meeting', 'other')),
  due_at timestamptz not null,
  assignee uuid,
  assignee_name text,
  done_at timestamptz,
  done_by uuid,
  result text,
  created_by uuid,
  created_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists deal_tasks_open_idx on public.deal_tasks (deal_id, due_at) where done_at is null;
create index if not exists deal_tasks_assignee_idx on public.deal_tasks (assignee, due_at) where done_at is null;

alter table public.deal_tasks enable row level security;

-- Читает тот, кто видит сделку (RLS deals срабатывает в подзапросе); пишет только сервер.
drop policy if exists deal_tasks_select on public.deal_tasks;
create policy deal_tasks_select on public.deal_tasks for select to authenticated
  using (exists (select 1 from public.deals d where d.id = deal_id));

revoke all on public.deal_tasks from anon;
revoke insert, update, delete on public.deal_tasks from authenticated;
grant select on public.deal_tasks to authenticated;
