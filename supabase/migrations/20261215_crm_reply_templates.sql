-- CRM 20.9: шаблоны ответов клиенту. Общие (owner_user_id is null) правят владелец и РОП,
-- личные — сам менеджер. Читает и пишет только сервер (/api/crm/templates) после проверки роли.
-- Подстановки в тексте: {имя} — имя клиента, {менеджер} — имя менеджера.

create table if not exists public.crm_reply_templates (
  id            bigserial primary key,
  text          text not null check (char_length(text) between 1 and 1000),
  owner_user_id uuid references public.users(id) on delete cascade,
  sort          int not null default 0,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists crm_reply_templates_owner_idx on public.crm_reply_templates (owner_user_id, sort);

alter table public.crm_reply_templates enable row level security;
revoke all on public.crm_reply_templates from anon, authenticated;

insert into public.crm_reply_templates (text, sort)
select t, n from (values
  ('Здравствуйте, {имя}! Подскажите размеры проёма — посчитаю сегодня', 1),
  ('Пришлите, пожалуйста, фото места установки', 2),
  ('Замер бесплатный, когда вам удобно?', 3),
  ('Перезвоню в течение 10 минут', 4),
  ('Срок изготовления 10 рабочих дней', 5)
) v(t, n)
where not exists (select 1 from public.crm_reply_templates where owner_user_id is null);
