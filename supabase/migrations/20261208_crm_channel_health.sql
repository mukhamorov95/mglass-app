-- «Входящие»: сторож каналов. По каждому каналу — когда было последнее обращение клиента и
-- сколько их было за 30 дней. Экран поднимает тревогу, если обычно живой канал замолчал
-- (lib/crm/channelHealth.ts). Из-за этого сторожа 07.12 нашлось, что чаты Авито M GLASS
-- не приходят с 19.11 — 18 дней никто не заметил.

create or replace function public.crm_channel_health()
returns table (channel text, last_in_at timestamptz, in_30d bigint, in_prev_30d bigint)
language sql stable as $$
  select a.channel,
         max(a.occurred_at) as last_in_at,
         count(*) filter (where a.occurred_at >= now() - interval '30 days') as in_30d,
         count(*) filter (where a.occurred_at <  now() - interval '30 days') as in_prev_30d
    from public.activities a
   where a.direction = 'in'
     and a.occurred_at >= now() - interval '60 days'
   group by a.channel
$$;

revoke all on function public.crm_channel_health() from public, anon, authenticated;
