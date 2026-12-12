-- New submissions opt in explicitly. Historic site_leads stay NULL; no bulk replay
-- of old inquiries or outbound calls. Apply this migration before the new handlers.
alter table public.site_leads
  add column if not exists crm_status text check (crm_status in ('pending', 'ready')),
  add column if not exists crm_due_at timestamptz,
  add column if not exists crm_retry_at timestamptz,
  add column if not exists crm_task_id bigint references public.deal_tasks(id) on delete set null,
  add column if not exists callback_request_id uuid,
  add column if not exists callback_claimed_at timestamptz,
  add column if not exists callback_result text check (callback_result in ('off','failed','pending','calling'));

create unique index if not exists site_leads_callback_request_uidx
  on public.site_leads(callback_request_id);
create index if not exists site_leads_recovery_idx
  on public.site_leads(crm_retry_at, id) where crm_status = 'pending';

create or replace function public.prepare_site_lead_crm(
  p_id bigint, p_phone_key text, p_stage text, p_label text, p_title text, p_task_title text
) returns table(deal_id bigint, task_id bigint, created boolean, ready boolean)
language plpgsql set search_path = '' as $$
declare
  lead public.site_leads%rowtype;
  d public.deals%rowtype;
  v_contact_id bigint;
  v_task_id bigint;
  v_new boolean;
  v_callback_title constant text := 'Перезвонить: клиент оставил номер на сайте';
  v_site_title constant text := 'Связаться по заявке с сайта';
begin
  if p_phone_key is null or p_phone_key !~ '^[0-9]{10}$'
    or p_task_title is null or p_task_title not in (v_callback_title, v_site_title) then
    raise exception 'invalid_site_lead';
  end if;
  select l.* into strict lead from public.site_leads l
    where l.id = p_id and l.crm_status is not null for update;
  if lead.crm_status = 'ready' then
    return query select lead.deal_id, lead.crm_task_id, false, true;
    return;
  end if;
  -- Serialize matching by phone across newly accepted site requests. It is not a
  -- global unique constraint: other entry points intentionally support multiple objects.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('site-lead:' || p_phone_key, 0));
  if lead.deal_id is not null then
    -- A deal may have been closed after initial linking; never reopen it on a retry.
    select x.* into d from public.deals x where x.id = lead.deal_id for update;
  else
    select x.* into d from public.deals x
      where x.phone_key = p_phone_key and x.system_of_record = 'app'
        and x.archived_at is null and x.lost_at is null and x.won_at is null
      order by x.updated_at desc, x.id desc limit 1 for update;
  end if;
  v_new := d.id is null;
  if v_new then
    select ch.contact_id into v_contact_id from public.contact_channels ch
      where ch.kind in ('phone','whatsapp') and ch.value = p_phone_key
      order by case when ch.kind = 'phone' then 0 else 1 end, ch.contact_id limit 1;
    insert into public.deals(client_name, phone, phone_key, title, tags, source, system_of_record,
      segment, contact_id, stage, stage_changed_at, created_by_name)
    values (trim(coalesce(lead.name,'')), lead.phone, p_phone_key, p_title, array['Сайт']::text[], 'site', 'app',
      'b2c', v_contact_id, p_stage, now(), p_label)
    returning * into d;
  end if;
  v_task_id := lead.crm_task_id;
  if v_task_id is null and d.archived_at is null and d.lost_at is null and d.won_at is null then
    select t.id into v_task_id from public.deal_tasks t where t.deal_id = d.id and t.done_at is null
      and t.kind = 'call' and (t.title = p_task_title or (p_task_title = v_site_title and t.title = v_callback_title))
      order by t.due_at, t.id limit 1 for update;
    if v_task_id is null then
      insert into public.deal_tasks(deal_id,title,kind,due_at,created_by_name)
        values (d.id,p_task_title,'call',coalesce(lead.crm_due_at,lead.created_at),p_label)
        returning id into v_task_id;
    end if;
  end if;
  if lead.deal_id is null then
    insert into public.deal_notes(deal_id,text,author_name) values (
      d.id,
      concat_ws(E'\n', case when not v_new then 'Повторная заявка' end,
        'Заявка: ' || p_label, nullif(lead.comment,'')),
      p_label);
  end if;
  update public.site_leads l set deal_id = d.id, crm_task_id = v_task_id where l.id = p_id;
  return query select d.id, v_task_id, v_new, false;
end
$$;

create or replace function public.finish_site_lead_crm(p_id bigint)
returns boolean language plpgsql set search_path = '' as $$
declare
  lead public.site_leads%rowtype;
  d public.deals%rowtype;
  t public.deal_tasks%rowtype;
  v_name text;
begin
  select l.* into strict lead from public.site_leads l
    where l.id = p_id and l.crm_status is not null for update;
  if lead.crm_status = 'ready' then return true; end if;
  if lead.deal_id is null then return false; end if;
  select x.* into strict d from public.deals x where x.id = lead.deal_id for update;
  if d.archived_at is null and d.lost_at is null and d.won_at is null then
    select u.name into v_name from public.users u where u.id = d.manager_id and u.active is not false;
    if not found or lead.crm_task_id is null then return false; end if;
    select x.* into t from public.deal_tasks x where x.id = lead.crm_task_id and x.deal_id = d.id for update;
    if not found then return false; end if;
    if t.done_at is null then
      update public.deal_tasks set assignee = d.manager_id, assignee_name = v_name where id = t.id
        and (assignee is distinct from d.manager_id or assignee_name is distinct from v_name);
    end if;
  end if;
  update public.site_leads set crm_status = 'ready', crm_retry_at = null where id = p_id;
  return true;
end
$$;

-- Claim only when CRM is ready AND the deal/task still agree. A claimed request
-- is never re-dispatched, including ambiguous provider timeout / process crash.
create or replace function public.claim_site_callback(p_id bigint)
returns text language plpgsql set search_path = '' as $$
declare v_ext text;
begin
  update public.site_leads l set callback_claimed_at = now()
    from public.deals d, public.deal_tasks t, public.users u
    where l.id = p_id and l.crm_status = 'ready' and l.callback_request_id is not null
      and l.callback_claimed_at is null and l.source like 'widget-%'
      and d.id = l.deal_id and d.archived_at is null and d.lost_at is null and d.won_at is null
      and t.id = l.crm_task_id and t.deal_id = d.id and t.done_at is null and t.assignee = d.manager_id
      and u.id = d.manager_id and u.active is true and pg_catalog.btrim(u.pbx_ext) ~ '^[0-9]+$'
      and pg_catalog.btrim(u.pbx_ext) !~ '^52[0-9]{2}$'
    returning pg_catalog.btrim(u.pbx_ext) into v_ext;
  return v_ext;
end
$$;

revoke all on function public.prepare_site_lead_crm(bigint,text,text,text,text,text) from public, anon, authenticated;
revoke all on function public.finish_site_lead_crm(bigint) from public, anon, authenticated;
revoke all on function public.claim_site_callback(bigint) from public, anon, authenticated;
grant execute on function public.prepare_site_lead_crm(bigint,text,text,text,text,text) to service_role;
grant execute on function public.finish_site_lead_crm(bigint) to service_role;
grant execute on function public.claim_site_callback(bigint) to service_role;
