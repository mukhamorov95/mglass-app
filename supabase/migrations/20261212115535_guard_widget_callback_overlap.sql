create or replace function public.claim_site_callback(p_id bigint)
returns text language plpgsql set search_path = '' as $$
declare
  v_ext text;
  v_deal bigint;
begin
  -- Both sites can submit the same deal while the first manager is still ringing.
  -- Serialize only that deal. Keep every intake and the assigned CRM task.
  select d.id into v_deal from public.deals d
    join public.site_leads l on l.deal_id = d.id
    where l.id = p_id and l.source like 'widget-%'
    for update of d;
  if not found then return null; end if;

  -- 10s auth + up to 60s ringing + margin. No automatic replay.
  if exists (select 1 from public.site_leads prev
      where prev.deal_id = v_deal and prev.source like 'widget-%'
        and prev.callback_claimed_at > clock_timestamp() - interval '90 seconds') then
    return null;
  end if;
  update public.site_leads l set callback_claimed_at = clock_timestamp()
    from public.deals d, public.deal_tasks t, public.users u
    where l.id = p_id and l.crm_status = 'ready' and l.callback_request_id is not null
      and l.callback_claimed_at is null and l.source like 'widget-%'
      and d.id = v_deal and d.id = l.deal_id and d.archived_at is null and d.lost_at is null and d.won_at is null
      and t.id = l.crm_task_id and t.deal_id = d.id and t.done_at is null and t.assignee = d.manager_id
      and u.id = d.manager_id and u.active is true and pg_catalog.btrim(u.pbx_ext) ~ '^[0-9]+$'
      and pg_catalog.btrim(u.pbx_ext) !~ '^52[0-9]{2}$'
    returning pg_catalog.btrim(u.pbx_ext) into v_ext;
  return v_ext;
end
$$;

revoke all on function public.claim_site_callback(bigint) from public, anon, authenticated;
grant execute on function public.claim_site_callback(bigint) to service_role;
