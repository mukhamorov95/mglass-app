-- Э1, шаг B: клиент ↔ amoCRM. Крон crm-amo-link по телефону находит контакт amo (только GET)
-- и, пока менеджеры работают в amo, берёт оттуда ответственного — как сейчас у менеджеров.
--   owner_source  'amo' — ответственный из amo, крон обновляет его вслед за amo;
--                 'app' — закрепили во «Входящих» вручную, крон его не трогает.
--   amo_checked_at — когда клиента последний раз сверяли с amo (не чаще раза в сутки).

alter table public.contacts
  add column if not exists owner_source   text,
  add column if not exists amo_checked_at timestamptz;

do $$ begin
  alter table public.contacts add constraint contacts_owner_source_check check (owner_source in ('amo', 'app'));
exception when duplicate_object then null; end $$;

-- Кого уже закрепили руками до этой миграции — это ручное закрепление.
update public.contacts set owner_source = 'app' where owner_user_id is not null and owner_source is null;

create index if not exists contacts_amo_check_idx on public.contacts (amo_checked_at nulls first, last_activity_at desc);
