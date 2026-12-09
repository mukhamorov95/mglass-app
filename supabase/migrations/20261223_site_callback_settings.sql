-- «Перезвоните мне» с сайтов (виджет связи, docs/sites/CONTACT_WIDGET_ROUTE.md, этап В2):
-- кому АТС звонит первым и в какие часы. Одна строка. Пока enabled = false, заявка виджета
-- остаётся обычной сделкой с задачей «Перезвонить», звонка нет.
create table if not exists public.site_callback_settings (
  id smallint primary key default 1 check (id = 1),
  enabled boolean not null default false,
  -- внутренний номер или очередь OnlinePBX: им АТС звонит первым, потом клиенту
  call_first text,
  -- ISO-день недели (1 = пн) → [начало, конец] по Москве; нет ключа — выходной.
  -- Стартовые часы — как в Envybox на mglass.pro 09.12.2026 (пн–пт 9–18, сб 9–17).
  hours jsonb not null default '{"1":["09:00","18:00"],"2":["09:00","18:00"],"3":["09:00","18:00"],"4":["09:00","18:00"],"5":["09:00","18:00"],"6":["09:00","17:00"]}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.site_callback_settings enable row level security;
revoke all on public.site_callback_settings from public, anon;
grant select, update on public.site_callback_settings to authenticated;
-- права по умолчанию в проекте выдают authenticated всё; строка одна — вставлять и удалять некому
revoke insert, delete, truncate, references, trigger on public.site_callback_settings from authenticated;

drop policy if exists site_callback_settings_owner_read on public.site_callback_settings;
create policy site_callback_settings_owner_read on public.site_callback_settings
  for select to authenticated using (public.is_owner());
drop policy if exists site_callback_settings_owner_update on public.site_callback_settings;
create policy site_callback_settings_owner_update on public.site_callback_settings
  for update to authenticated using (public.is_owner()) with check (public.is_owner());

insert into public.site_callback_settings (id) values (1) on conflict (id) do nothing;
