-- Owner-delegated replies only. A single immutable target per incoming turn.
create table public.ivan_chat_replies (
  inquiry_id bigint not null references public.b2b_inquiries(id),
  chat_id text not null,
  inbound_id text not null references public.glasmen_chat_messages(msg_id),
  body text not null check(length(trim(body)) between 1 and 1500),
  state text not null default 'queued' check(state in ('queued','sending','sent','stale','review','cancelled')),
  created_at timestamptz not null default now(),
  sent_id text,
  checked_at timestamptz,
  primary key(chat_id,inbound_id)
);
create index ivan_chat_pending on public.ivan_chat_replies(created_at) where state='queued';
alter table public.ivan_chat_replies enable row level security;
revoke all on public.ivan_chat_replies from public,anon,authenticated;
grant select,insert,update on public.ivan_chat_replies to service_role;
