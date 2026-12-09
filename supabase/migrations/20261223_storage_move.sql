-- Перенос файлов в Yandex Object Storage: крон storage-move берёт кандидатов отсюда.
-- Только service_role: имена файлов чертежей и монтажей наружу не отдаются.
create or replace function public.storage_move_candidates(p_limit int, p_min_age interval)
returns table (bucket_id text, name text, size bigint, mimetype text, updated_at timestamptz)
language sql security definer set search_path = '' as $$
  select o.bucket_id, o.name, (o.metadata->>'size')::bigint, o.metadata->>'mimetype', o.updated_at
  from storage.objects o
  where ((o.bucket_id = 'b2b-attachments' and o.name like 'order-drawings/%') or o.bucket_id = 'montage-media')
    and o.updated_at < now() - p_min_age
  order by o.updated_at
  limit p_limit
$$;

create or replace function public.storage_object_stamp(p_bucket text, p_name text)
returns timestamptz
language sql security definer set search_path = '' as $$
  select o.updated_at from storage.objects o where o.bucket_id = p_bucket and o.name = p_name
$$;

revoke all on function public.storage_move_candidates(int, interval) from public, anon, authenticated;
revoke all on function public.storage_object_stamp(text, text) from public, anon, authenticated;
grant execute on function public.storage_move_candidates(int, interval) to service_role;
grant execute on function public.storage_object_stamp(text, text) to service_role;
