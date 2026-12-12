-- Post-sale dispatch is not a sales or production task. Contact/address never
-- enter shared shop boards, background task queues or notifications.
create table public.service_dispatch_tasks (
  id uuid primary key,
  deal_id bigint not null references public.deals(id) on delete cascade,
  order_no text,
  assignee_id uuid not null,
  created_by uuid not null,
  contact text not null check (char_length(btrim(contact)) between 1 and 200),
  address text not null check (char_length(btrim(address)) between 1 and 350),
  items jsonb not null check (
    case when jsonb_typeof(items) = 'array' then jsonb_array_length(items) between 1 and 10 else false end
  ),
  note text check (char_length(note) <= 500),
  due_on date not null,
  status text not null default 'open' check (status in ('open', 'blocked', 'done')),
  blocker text check (char_length(blocker) <= 350),
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'done') = (done_at is not null)),
  check ((status = 'blocked') = (blocker is not null))
);

create index service_dispatch_assignee_due_idx on public.service_dispatch_tasks (assignee_id, due_on, id);
create index service_dispatch_due_idx on public.service_dispatch_tasks (due_on, id);
create index service_dispatch_deal_idx on public.service_dispatch_tasks (deal_id);

alter table public.service_dispatch_tasks enable row level security;
revoke all on public.service_dispatch_tasks from public, anon, authenticated;
grant select, insert, update on public.service_dispatch_tasks to service_role;
