-- Шаг F первого этапа CRM: ИИ-сводка по клиенту во «Входящих».
-- Сводка хранится, чтобы не платить за вызов модели при каждом открытии карточки;
-- based_on_at — время последнего события, по которому она написана: новее событие — сводка устарела.
-- Доступ только service-role (API проверяет владельца), RLS без политик закрывает anon и authenticated.

create table if not exists public.crm_contact_summaries (
  contact_id   bigint primary key references public.contacts(id) on delete cascade,
  summary      jsonb not null,
  based_on_at  timestamptz,
  events_used  int not null,
  model        text not null,
  usage        jsonb,
  created_by   uuid references auth.users(id),
  created_at   timestamptz not null default now()
);
alter table public.crm_contact_summaries enable row level security;
revoke all on public.crm_contact_summaries from anon, authenticated;

-- Расчёты клиента: по последним 10 цифрам телефона или WhatsApp клиента. Суммы — из расчёта
-- как есть (final_price), модель их не видит и не пересказывает.
create or replace function public.crm_contact_calculations(p_contact_id bigint)
returns table (id bigint, created_at timestamptz, product_type text, final_price numeric, status text, order_number text)
language sql stable security definer set search_path = public as $$
  with ph as (
    select distinct right(regexp_replace(value, '\D', '', 'g'), 10) p
    from contact_channels
    where contact_id = p_contact_id and kind in ('phone', 'whatsapp')
      and length(regexp_replace(value, '\D', '', 'g')) >= 10
  )
  select c.id, c.created_at, c.product_type, c.final_price, c.status, c.order_number
  from calculations c
  join ph on right(regexp_replace(coalesce(c.client_phone, ''), '\D', '', 'g'), 10) = ph.p
  where c.archived_at is null
  order by c.created_at desc
  limit 20
$$;
revoke all on function public.crm_contact_calculations(bigint) from public, anon, authenticated;
grant execute on function public.crm_contact_calculations(bigint) to service_role;
