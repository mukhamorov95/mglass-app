-- У3/У8/У9: справочник правил разнесения выписки и журнал пачек.
-- Накатано на прод 09.12.2026 через apply_migration (accounting_posting_rules,
-- accounting_posting_batches) ДО кода, который их читает.

create table if not exists public.accounting_posting_rules (
  id bigserial primary key,
  unit text not null check (unit in ('ip','ooo')),
  direction text not null check (direction in ('in','out')),
  inn text not null,
  counterparty_sample text,
  fund_id bigint not null references public.cashflow_funds(id),
  subfund_id bigint references public.cashflow_subfunds(id),
  account text,
  note text,
  auto boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  created_by_name text,
  updated_at timestamptz not null default now(),
  updated_by_name text
);
create unique index if not exists accounting_posting_rules_key
  on public.accounting_posting_rules (unit, direction, inn);
alter table public.accounting_posting_rules enable row level security;

create table if not exists public.accounting_posting_batches (
  id bigserial primary key,
  unit text not null check (unit in ('ip','ooo')),
  created_at timestamptz not null default now(),
  created_by uuid,
  created_by_name text,
  rows_count integer not null default 0,
  amount_in numeric(14,2) not null default 0,
  amount_out numeric(14,2) not null default 0,
  reverted_at timestamptz,
  reverted_by_name text
);
alter table public.accounting_posting_batches enable row level security;

alter table public.cashflow_entries
  add column if not exists posting_batch_id bigint references public.accounting_posting_batches(id),
  add column if not exists posting_rule_id bigint references public.accounting_posting_rules(id);
create index if not exists cashflow_entries_posting_batch
  on public.cashflow_entries (posting_batch_id) where posting_batch_id is not null;

-- Политик нет сознательно: обе таблицы читает и пишет только сервер (service-role)
-- после requireRole(FIN_ROLES). Браузер к ним не ходит.

alter table public.bank_statement_rows
  add column if not exists posting_batch_id bigint references public.accounting_posting_batches(id);
create index if not exists bank_statement_rows_posting_batch
  on public.bank_statement_rows (posting_batch_id) where posting_batch_id is not null;
