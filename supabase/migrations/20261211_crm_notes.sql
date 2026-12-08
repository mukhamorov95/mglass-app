-- Примечание в карточке клиента (kind='note'): видят сотрудники, клиенту не уходит.
-- Не должно двигать клиента во «Входящих»: не обновляет last_activity_at и не становится
-- «последним сообщением» (иначе пропадёт «мяч у клиента» и сменится превью строки).

create or replace function public.activities_touch_contact()
 returns trigger
 language plpgsql
as $function$
begin
  if new.contact_id is not null and new.kind <> 'note' then
    update public.contacts
       set last_activity_at = greatest(coalesce(last_activity_at, new.occurred_at), new.occurred_at)
     where id = new.contact_id;
  end if;
  return new;
end $function$;

create or replace function public.crm_inbox(p_since timestamp with time zone, p_limit integer default 300)
 returns table(contact_id bigint, name text, last_activity_at timestamp with time zone, last_reply_at timestamp with time zone, waiting_since timestamp with time zone, last_in_at timestamp with time zone, missed_only boolean, owner_user_id uuid, owner_name text, last_kind text, last_channel text, last_direction text, last_author_kind text, last_text text, last_meta jsonb, channels jsonb)
 language sql
 stable
as $function$
  with c as (
    select id, name, last_activity_at, owner_user_id
      from public.contacts
     where last_activity_at >= p_since
     order by last_activity_at desc
     limit greatest(p_limit, 1)
  ),
  r as (
    select c.id,
           (select max(a.occurred_at) from public.activities a
             where a.contact_id = c.id
               and ((a.direction = 'out' and a.author_kind = 'manager')
                 or (a.kind = 'call' and a.direction = 'out')
                 or (a.kind = 'call' and a.direction = 'in' and coalesce((a.meta->>'talk_sec')::int, 0) > 0))
           ) as last_reply_at
      from c
  ),
  w as (
    select r.id, r.last_reply_at,
           min(a.occurred_at) as waiting_since,
           max(a.occurred_at) as last_in_at,
           bool_and(a.kind = 'call') as missed_only
      from r
      left join public.activities a
        on a.contact_id = r.id
       and a.direction = 'in'
       and not (a.kind = 'call' and coalesce((a.meta->>'talk_sec')::int, 0) > 0)
       and a.occurred_at > coalesce(r.last_reply_at, '-infinity'::timestamptz)
     group by r.id, r.last_reply_at
  )
  select c.id,
         c.name,
         c.last_activity_at,
         w.last_reply_at,
         w.waiting_since,
         w.last_in_at,
         w.missed_only,
         c.owner_user_id,
         (select u.name from public.users u where u.id = c.owner_user_id),
         l.kind, l.channel, l.direction, l.author_kind, left(l.text, 300), l.meta,
         (select coalesce(jsonb_agg(jsonb_build_object('kind', ch.kind, 'value', ch.value, 'label', ch.label) order by ch.id), '[]'::jsonb)
            from public.contact_channels ch where ch.contact_id = c.id) as channels
    from c
    join w on w.id = c.id
    left join lateral (
      select a.kind, a.channel, a.direction, a.author_kind, a.text, a.meta
        from public.activities a
       where a.contact_id = c.id and a.kind <> 'note'
       order by a.occurred_at desc
       limit 1
    ) l on true
$function$;
