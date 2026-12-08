-- Передача сделки сметчику (lib/deals/smetaHandoff.ts): заявка из карточки сделки,
-- пакет данных из CRM на момент заявки, смета по строкам и черновик КП.
-- Себестоимость — финдеталь: таблицу читает и пишет только сервер (/api/deals/[id]/smeta,
-- коннектор Claude), роли проверяются в коде.

create table if not exists public.deal_estimates (
  id                bigserial primary key,
  deal_id           bigint not null references public.deals(id) on delete cascade,
  status            text not null default 'requested'
                    check (status in ('requested', 'estimated', 'kp_draft', 'cancelled')),
  request_note      text,
  requested_by      uuid,
  requested_by_name text,
  brief             jsonb not null default '{}'::jsonb,   -- пакет сделки на момент заявки
  missing           jsonb not null default '[]'::jsonb,   -- чего не хватило (проверка агента продаж)
  lines             jsonb,                                -- строки себестоимости от сметчика
  items             jsonb,                                -- позиции КП с ценой
  cost              numeric,
  price_target      numeric,
  price_min         numeric,
  margin_target     numeric,
  margin_min        numeric,
  rates_as_of       text,
  estimate_note     text,
  estimated_by      text,
  estimated_at      timestamptz,
  kp_id             bigint references public.commercial_proposals(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists deal_estimates_deal_idx on public.deal_estimates (deal_id, created_at desc);
create index if not exists deal_estimates_queue_idx on public.deal_estimates (status) where status = 'requested';

alter table public.deal_estimates enable row level security;
revoke all on public.deal_estimates from anon, authenticated;
