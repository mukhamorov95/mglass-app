-- Тень Ивана на переписках сделок amoCRM (Wazzup: WhatsApp, Telegram, MAX).
-- У таких черновиков нет карточки Авито: lead_id пустой, чат — chat_id.
alter table public.ivan_shadow_drafts alter column lead_id drop not null;
alter table public.ivan_shadow_drafts add column if not exists source text not null default 'avito';
alter table public.ivan_shadow_drafts add column if not exists chat_id text;
alter table public.ivan_shadow_drafts add column if not exists chat_type text;
alter table public.ivan_shadow_drafts add column if not exists client_at timestamptz;
do $$ begin
  alter table public.ivan_shadow_drafts add constraint ivan_shadow_drafts_source_chk check (source in ('avito', 'chat'));
exception when duplicate_object then null; end $$;
-- Один черновик на ход клиента: два прогона крона не задублируют.
create unique index if not exists ivan_shadow_drafts_chat_turn_uq
  on public.ivan_shadow_drafts (chat_id, client_at) where source = 'chat';
