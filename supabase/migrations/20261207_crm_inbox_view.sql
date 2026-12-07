-- Э1 розничной CRM, экран «Входящие»: по клиенту — последнее событие и кто ждёт ответа.
-- Ждёт ответа: после последнего нашего исходящего (сообщение или звонок) есть входящее
-- сообщение клиента или пропущенный входящий звонок. waiting_since — самое раннее из них:
-- от него считается таймер первого ответа (норматив владельца — 15 минут).
-- Вид читают только серверные маршруты под service-role, как и сами таблицы.

create or replace view public.crm_inbox with (security_invoker = true) as
with last_out as (
  select contact_id, max(occurred_at) as at
    from public.activities
   where direction = 'out'
   group by contact_id
),
pending as (
  select a.contact_id, min(a.occurred_at) as waiting_since, count(*) as unanswered
    from public.activities a
    left join last_out o on o.contact_id = a.contact_id
   where a.direction = 'in'
     and (a.kind = 'message' or (a.kind = 'call' and coalesce((a.meta->>'answered')::boolean, false) = false))
     and (o.at is null or a.occurred_at > o.at)
   group by a.contact_id
),
last_event as (
  select distinct on (contact_id) contact_id, kind, channel, direction, author_kind, text, occurred_at
    from public.activities
   where contact_id is not null
   order by contact_id, occurred_at desc, id desc
)
select c.id,
       c.name,
       c.segment,
       c.owner_user_id,
       l.kind        as last_kind,
       l.channel     as last_channel,
       l.direction   as last_direction,
       l.author_kind as last_author_kind,
       left(l.text, 300) as last_text,
       l.occurred_at as last_at,
       o.at          as last_out_at,
       p.waiting_since,
       coalesce(p.unanswered, 0) as unanswered
  from public.contacts c
  join last_event l on l.contact_id = c.id
  left join last_out o on o.contact_id = c.id
  left join pending p on p.contact_id = c.id;

revoke all on public.crm_inbox from anon, authenticated;
