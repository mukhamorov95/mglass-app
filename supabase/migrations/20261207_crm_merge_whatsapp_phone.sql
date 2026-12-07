-- Склейка клиентов, которых первый проход crm-project разделил надвое: WhatsApp-чат
-- завёл клиента с каналом whatsapp:<номер>, а звонок АТС с того же номера — второго
-- с каналом phone:<номер>. С этого PR WhatsApp несёт и канал phone, новых разрывов нет.
--
-- Идемпотентно: повторный запуск ничего не находит. Остаётся клиент с меньшим id, к нему
-- переезжают лента, каналы и сделки; второй удаляется. Каналы уникальны глобально
-- (unique(kind, value)), поэтому переносятся без конфликтов.
-- Применять после выкладки исправления lib/crm/sources.ts, иначе разрывы появятся снова.

do $$
declare
  r record;
  keep_id bigint;
  drop_id bigint;
begin
  loop
    select w.contact_id as a, p.contact_id as b into r
      from public.contact_channels w
      join public.contact_channels p on p.kind = 'phone' and p.value = w.value and p.contact_id <> w.contact_id
     where w.kind = 'whatsapp'
     limit 1;
    exit when not found;

    keep_id := least(r.a, r.b);
    drop_id := greatest(r.a, r.b);

    update public.activities       set contact_id = keep_id where contact_id = drop_id;
    update public.deals            set contact_id = keep_id where contact_id = drop_id;
    update public.contact_channels set contact_id = keep_id where contact_id = drop_id;
    update public.contacts k
       set name             = coalesce(k.name, d.name),
           owner_user_id    = coalesce(k.owner_user_id, d.owner_user_id),
           last_activity_at = greatest(k.last_activity_at, d.last_activity_at),
           updated_at       = now()
      from public.contacts d
     where k.id = keep_id and d.id = drop_id;
    delete from public.contacts where id = drop_id;
  end loop;

  insert into public.contact_channels (contact_id, kind, value)
  select w.contact_id, 'phone', w.value
    from public.contact_channels w
   where w.kind = 'whatsapp'
     and not exists (select 1 from public.contact_channels p where p.kind = 'phone' and p.value = w.value)
  on conflict (kind, value) do nothing;
end $$;
