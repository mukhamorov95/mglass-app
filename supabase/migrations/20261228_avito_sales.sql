-- Only server-side service role. One reservation per chat and action, including ambiguous sends.
create table public.avito_sales_dispatch (
  segment text not null check (segment in ('b2b','b2c')),
  chat_id text not null,
  action text not null check (action in ('welcome','price')),
  body text not null,
  state text not null default 'reserved' check (state in ('reserved','sent','review')),
  created_at timestamptz not null default now(),
  primary key(segment,chat_id,action)
);
create table public.glasmen_chat_messages (
  msg_id text primary key,
  chat_id text not null,
  direction text not null check (direction in ('in','out')),
  body text not null,
  sent_at timestamptz not null
);
create index glasmen_chat_history on public.glasmen_chat_messages(chat_id,sent_at);
alter table public.avito_sales_dispatch enable row level security;
alter table public.glasmen_chat_messages enable row level security;
revoke all on public.avito_sales_dispatch,public.glasmen_chat_messages from public,anon,authenticated;
grant select,insert,update on public.avito_sales_dispatch,public.glasmen_chat_messages to service_role;
create table public.avito_sales_control (
  segment text primary key check (segment in ('b2b','b2c')),
  enabled_since timestamptz,
  account_id bigint not null
);
alter table public.avito_sales_control enable row level security;
revoke all on public.avito_sales_control from public,anon,authenticated;
grant select,insert,update on public.avito_sales_control to service_role;
