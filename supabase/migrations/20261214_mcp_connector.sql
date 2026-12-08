-- Коннектор Claude (MCP): OAuth-клиенты, коды, токены и журнал вызовов.
-- Всё только для сервера: RLS включён, политик нет, anon/authenticated без прав.
-- Токены и коды хранятся только хэшем sha256 — утечка таблицы не даёт доступа.

create table if not exists public.mcp_oauth_clients (
  client_id     text primary key,
  client_name   text,
  redirect_uris text[] not null,
  created_at    timestamptz not null default now()
);

create table if not exists public.mcp_oauth_codes (
  code_hash      text primary key,
  client_id      text not null references public.mcp_oauth_clients(client_id) on delete cascade,
  user_id        uuid not null,
  redirect_uri   text not null,
  code_challenge text not null,
  resource       text,
  expires_at     timestamptz not null,
  used_at        timestamptz,
  created_at     timestamptz not null default now()
);

create table if not exists public.mcp_oauth_tokens (
  id                 bigserial primary key,
  access_hash        text not null unique,
  refresh_hash       text unique,
  client_id          text not null references public.mcp_oauth_clients(client_id) on delete cascade,
  user_id            uuid not null,
  access_expires_at  timestamptz not null,
  refresh_expires_at timestamptz,
  revoked_at         timestamptz,
  last_used_at       timestamptz,
  created_at         timestamptz not null default now()
);
create index if not exists mcp_oauth_tokens_user_idx on public.mcp_oauth_tokens (user_id, created_at desc);

create table if not exists public.mcp_audit_log (
  id         bigserial primary key,
  user_id    uuid,
  client_id  text,
  method     text not null,
  tool       text,
  args       jsonb,
  ok         boolean not null,
  error      text,
  ms         integer,
  created_at timestamptz not null default now()
);
create index if not exists mcp_audit_log_created_idx on public.mcp_audit_log (created_at desc);

alter table public.mcp_oauth_clients enable row level security;
alter table public.mcp_oauth_codes   enable row level security;
alter table public.mcp_oauth_tokens  enable row level security;
alter table public.mcp_audit_log     enable row level security;
revoke all on public.mcp_oauth_clients, public.mcp_oauth_codes, public.mcp_oauth_tokens, public.mcp_audit_log from anon, authenticated;

-- Задачи, поставленные из Claude, помечаются источником 'claude'.
alter table public.owner_tasks drop constraint if exists owner_tasks_source_check;
alter table public.owner_tasks add constraint owner_tasks_source_check check (source in ('voice','text','claude'));
