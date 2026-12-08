-- Источник клиента в CRM приложения — сайт, с которого он написал в WhatsApp/Telegram.
-- Кнопки сайтов ведут на линию 925 с готовым текстом «Пишу с сайта <домен>»; разборщик
-- Wazzup (lib/crm/sources.ts → lib/crm/project.ts) ставит домен из первого такого сообщения.
-- Только новые колонки, существующие данные не меняются. В amoCRM ничего не пишется.
alter table public.contacts
  add column if not exists source_site text,
  add column if not exists source_at   timestamptz;

create index if not exists contacts_source_site_idx on public.contacts (source_site) where source_site is not null;
