alter table public.b2b_inquiries add column if not exists yandex_message_key text;
create unique index if not exists b2b_yandex_message_unique on public.b2b_inquiries(yandex_message_key);
