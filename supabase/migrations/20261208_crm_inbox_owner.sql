-- «Входящие»: ответственный менеджер в списке (шаг A Э1: «Взять», «Закрепить», «Закрыть без
-- ответа»). Функция дополнительно отдаёт owner_user_id и owner_name. «Закрыть без ответа» —
-- событие ленты kind='system', direction='out', author_kind='manager': ожидание по нему
-- сбрасывается тем же правилом, что и ответом, и в ленте видно, кто и когда закрыл.

drop function if exists public.crm_inbox(timestamptz, int);

create function public.crm_inbox(p_since timestamptz, p_limit int default 300)
returns table (
  contact_id       bigint,
  name             text,
  last_activity_at timestamptz,
  last_reply_at    timestamptz,
  waiting_since    timestamptz,
  last_in_at       timestamptz,
  missed_only      boolean,
  owner_user_id    uuid,
  owner_name       text,
  last_kind        text,
  last_channel     text,
  last_direction   text,
  last_author_kind text,
  last_text        text,
  last_meta        jsonb,
  channels         jsonb
)
language sql stable as $$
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
       where a.contact_id = c.id
       order by a.occurred_at desc
       limit 1
    ) l on true
$$;

revoke all on function public.crm_inbox(timestamptz, int) from public, anon, authenticated;
