-- Э1 розничной CRM, «Входящие»: список клиентов с тем, кто дольше ждёт ответа сверху.
--
-- Клиент ждёт, если после его последнего обращения (сообщение или звонок) никто из
-- людей ему не ответил. Ответ — исходящее сообщение менеджера, любой исходящий звонок
-- или принятый входящий звонок. Ответ бота Авито ответом не считается: норматив первого
-- ответа — про человека (решение владельца 07.12: 15 минут, мягкий).
--
-- waiting_since — первое обращение после последнего ответа: от него идёт таймер.
-- Читает только сервер под service-role (права ролей входа сняты, как у самих таблиц).

create or replace function public.crm_inbox(p_since timestamptz, p_limit int default 300)
returns table (
  contact_id       bigint,
  name             text,
  last_activity_at timestamptz,
  last_reply_at    timestamptz,
  waiting_since    timestamptz,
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
    select id, name, last_activity_at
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
  )
  select c.id,
         c.name,
         c.last_activity_at,
         r.last_reply_at,
         (select min(a.occurred_at) from public.activities a
           where a.contact_id = c.id
             and a.direction = 'in'
             and not (a.kind = 'call' and coalesce((a.meta->>'talk_sec')::int, 0) > 0)
             and a.occurred_at > coalesce(r.last_reply_at, '-infinity'::timestamptz)
         ) as waiting_since,
         l.kind, l.channel, l.direction, l.author_kind, left(l.text, 300), l.meta,
         (select coalesce(jsonb_agg(jsonb_build_object('kind', ch.kind, 'value', ch.value, 'label', ch.label) order by ch.id), '[]'::jsonb)
            from public.contact_channels ch where ch.contact_id = c.id) as channels
    from c
    join r on r.id = c.id
    left join lateral (
      select a.kind, a.channel, a.direction, a.author_kind, a.text, a.meta
        from public.activities a
       where a.contact_id = c.id
       order by a.occurred_at desc
       limit 1
    ) l on true
$$;

revoke all on function public.crm_inbox(timestamptz, int) from public, anon, authenticated;
