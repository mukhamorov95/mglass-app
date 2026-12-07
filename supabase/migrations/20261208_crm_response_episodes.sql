-- «Входящие», шаг E: эпизоды первого ответа для цифр руководителя (lib/crm/responseStats.ts).
-- Эпизод начинается с обращения клиента, перед которым ему уже ответили (или с первого
-- обращения вообще); заканчивается первым ответом человека: сообщение менеджера, исходящий
-- звонок, принятый входящий. Бот не считается. Рабочие минуты считает код, не база.

create or replace function public.crm_response_episodes(p_since timestamptz)
returns table (contact_id bigint, started_at timestamptz, start_kind text, start_channel text, replied_at timestamptz, replied_by text)
language sql stable as $$
  with ev as (
    select a.contact_id, a.occurred_at, a.kind, a.channel,
           (a.direction = 'in' and not (a.kind = 'call' and coalesce((a.meta->>'talk_sec')::int, 0) > 0)) as is_in,
           ((a.direction = 'out' and a.author_kind = 'manager')
             or (a.kind = 'call' and a.direction = 'out')
             or (a.kind = 'call' and a.direction = 'in' and coalesce((a.meta->>'talk_sec')::int, 0) > 0)) as is_reply
      from public.activities a
     where a.contact_id is not null
       and a.occurred_at >= p_since - interval '30 days'
  ),
  marked as (
    select ev.*,
           max(case when is_reply then occurred_at end) over w_prev as prev_reply,
           max(case when is_in then occurred_at end) over w_prev as prev_in
      from ev
    window w_prev as (partition by contact_id order by occurred_at rows between unbounded preceding and 1 preceding)
  )
  select m.contact_id, m.occurred_at, m.kind, m.channel,
         r.occurred_at, coalesce(r.author_name, case when r.kind = 'call' then 'звонок' end)
    from marked m
    left join lateral (
      select e.occurred_at, e.author_name, e.kind from public.activities e
       where e.contact_id = m.contact_id
         and e.occurred_at > m.occurred_at
         and ((e.direction = 'out' and e.author_kind = 'manager')
           or (e.kind = 'call' and e.direction = 'out')
           or (e.kind = 'call' and e.direction = 'in' and coalesce((e.meta->>'talk_sec')::int, 0) > 0))
       order by e.occurred_at limit 1
    ) r on true
   where m.is_in
     and m.occurred_at >= p_since
     and (m.prev_in is null or m.prev_in <= coalesce(m.prev_reply, '-infinity'::timestamptz))
$$;

revoke all on function public.crm_response_episodes(timestamptz) from public, anon, authenticated;
