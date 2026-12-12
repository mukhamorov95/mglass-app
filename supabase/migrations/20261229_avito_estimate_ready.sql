create table public.avito_estimate_ready (
 estimate_id bigint primary key references public.deal_estimates(id) on delete cascade,
 estimated_at timestamptz not null,
 amount numeric not null check(amount>0)
);
alter table public.avito_estimate_ready enable row level security;
revoke all on public.avito_estimate_ready from public,anon,authenticated;
grant select,insert,update on public.avito_estimate_ready to service_role;
