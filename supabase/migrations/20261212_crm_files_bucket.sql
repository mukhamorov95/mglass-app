-- Вложения к примечаниям в карточке клиента CRM: закрытое хранилище, доступ только
-- через сервер (service-role) и подписанные ссылки на час. Политик для anon/authenticated нет.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('crm-files', 'crm-files', false, 4194304, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
